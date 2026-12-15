// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "The parser" and "Evaluation"). A `some`
// literal declares its variables as locals of the body it stands in: from there on they are new variables,
// shadowing any outer variable or rule of the same name, and the rule head sees them. The declaration itself
// binds nothing and holds once; the variables take their values from the literals after it, by unification,
// iteration or assignment to a pattern. When `in` follows the variables the literal is `some … in`, handed to
// that leaf's entry with the variables already read (DESIGN.md "The parser").
//
// The compile checks of a declaration (declared twice, assigned above, unused) are the `locals` stage's
// (L012-assign, which reads a `Some` literal as written here); this leaf is the syntax and the scope. The core
// keeps a local by its source name, so the scope is made here: evaluating a `Some` literal drops any outer
// binding of its names, and what later literals bind is the declared variable.
//
// One binding order is this leaf's too, because its example is the fixpoint `some foo; foo == input.foos[foo]`:
// OPA's safety pass runs a ref that binds a variable before the comparison that reads it, on either side of the
// operator. A comparison whose one side is a still-unbound variable and whose other side holds a ref keyed by
// that variable therefore evaluates the ref side first, once per binding it gives, and compares under each.

import { Env } from '../core/env.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { compare } from '../core/value.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// A variable of a `some` declaration: a plain name, never a keyword or a pattern.
function parseVar(p) {
  const tok = p.peek();
  if (tok.type !== 'ident') p.fail('expected variable');
  p.next();
  return { kind: 'Var', name: tok.value, text: tok.text };
}

// `some … in`, with the variables read so far: that leaf's entry when it has landed, else the literal as the
// evaluation core already reads it (a key and a value, or a value alone, over a domain term).
function parseSomeIn(p, start, vars) {
  const parse = syntaxOf('literal', 'some in');
  if (parse !== undefined && parse.name !== 'stub') return parse(p, start, vars);
  if (vars.length === 0) p.fail('expected variable');
  p.expect('in');
  const domain = p.parseTerm();
  const [key, value] = vars.length === 2 ? vars : [null, vars[0]];
  return { kind: 'SomeIn', text: p.text(start), key, value, domain, negated: false, with: [] };
}

function parseSome(p, start) {
  // `some.foo` is a ref whose head is a rule named `some`, not a declaration.
  if (p.at('.')) {
    p.reset({ ...p.mark(), pos: p.mark().pos - 1 });
    let term = tryCommaIn(p, p.parseTerm());
    if (p.at('=') || p.at(':=')) {
      const op = p.next();
      term = {
        kind: 'Call', text: p.text(start), fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
        args: [term, p.parseTerm()], target: null, infix: op.value,
      };
    }
    return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
  }
  // A pattern first (`some [a, b] in xs`) is the `some … in` leaf's to read, with no variable read yet.
  if (p.peek().type !== 'ident') return parseSomeIn(p, start, []);
  const first = parseVar(p);
  if (p.at('in')) return parseSomeIn(p, start, [first]);
  const vars = [first];
  while (p.accept(',')) {
    // A second variable followed by `in` is the key of a `some k, v in xs`, not a longer declaration.
    if (vars.length === 1 && p.peek().type === 'ident' && p.peek(1).value === 'in') {
      return parseSomeIn(p, start, [first, parseVar(p)]);
    }
    vars.push(parseVar(p));
  }
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

// `env` with no binding of `names`: the declared variables start unbound whatever stood outside, every other
// binding kept, innermost first as it was.
function without(env, names) {
  const kept = [];
  for (let frame = env.frame; frame !== null; frame = frame.next) {
    if (!names.has(frame.name) && !kept.some(([name]) => name === frame.name)) kept.push([frame.name, frame.value]);
  }
  let out = new Env(env.ctx);
  for (const [name, value] of kept.reverse()) out = out.bind(name, value);
  return out;
}

function* evalSome(literal, env) {
  yield without(env, new Set(literal.vars.map((v) => v.name)));
}

defineNode('Some', evalSome);
// The evaluation core answers a `Some` literal with the env unchanged; the declaration's scope is this leaf's.
intercept('literal', 'Some', (literal, env) => evalSome(literal, env));

const COMPARISONS = new Map([
  ['equal', (sign) => sign === 0], ['neq', (sign) => sign !== 0], ['lt', (sign) => sign < 0],
  ['lte', (sign) => sign <= 0], ['gt', (sign) => sign > 0], ['gte', (sign) => sign >= 0],
]);

// Whether `term` holds a ref keyed by the variable `name`, outside any comprehension: evaluating it can bind
// the variable by iteration.
function bindsByRef(term, name) {
  if (term === null || typeof term !== 'object') return false;
  if (Array.isArray(term)) return term.some((item) => bindsByRef(item, name));
  if (term.kind === 'Ref' && term.path.some((seg) => seg.kind === 'Var' && seg.name === name)) return true;
  if (term.kind?.endsWith('Compr')) return false;
  return Object.entries(term).some(([field, value]) => field !== 'fn' && field !== 'target' && bindsByRef(value, name));
}

// A comparison one side of which is an unbound variable the other side's ref binds: the ref side first. It
// stands in front of the call itself, so a query expression (which the API evaluates as a term) and a body
// literal take the same order.
function* evalComparison(term, env, next) {
  const holds = term.target?.kind === 'builtin' ? COMPARISONS.get(term.target.name) : undefined;
  if (holds === undefined || term.args.length !== 2) {
    yield* next();
    return;
  }
  const [a, b] = term.args;
  const other = a.kind === 'Var' && !env.isBound(a.name) && bindsByRef(b, a.name) ? b
    : b.kind === 'Var' && !env.isBound(b.name) && bindsByRef(a, b.name) ? a : null;
  if (other === null) {
    yield* next();
    return;
  }
  for (const [, bound] of evaluate(other, env)) {
    for (const [left, e1] of evaluate(a, bound)) {
      for (const [right, e2] of evaluate(b, e1)) yield [holds(compare(left, right)), e2];
    }
  }
}

intercept('node', 'Call', evalComparison);
