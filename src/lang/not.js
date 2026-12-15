// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "The parser" and "Evaluation"). A negated literal
// holds exactly when the literal under it does not: it is false, or undefined (no value at all), under the
// variables bound around it. Nothing the inner literal binds escapes: the env that holds is the env that came in,
// so a variable only the negation mentions is existential inside it and unbound after it. `not { … }` is the
// explicit body, a conjunction under the negation, written as an `And` of that body so every pass that already
// walks an `and` operand (resolution, locals, the checks) walks it too.
//
// OPA's safety pass also runs a negated literal after the literals that bind its variables, wherever they are
// written (`not a = f(1); a = f(2)`): the core's unsafe check refuses that order instead, so this leaf moves a
// negated literal behind a later literal that binds one of its variables and asks the checks again. A variable
// only a declaration (`:=`, `some`) binds later is a different variable, so that never moves the negation.

import { checkCalls } from '../compiler/modules/calls.js';
import { checkRefs } from '../compiler/modules/refs.js';
import { checkUnsafe } from '../compiler/modules/safety.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One expression literal, as the parser core reads one no leaf owns, negated. Reading only the expression (not a
// whole literal) leaves a following `and`/`or` to the parser core, so `not a and b` is `(not a) and b`.
function parseNegated(p, start) {
  // `not.foo` is a ref whose head is a rule named `not`, not a negation.
  if (p.at('.')) {
    p.reset({ ...p.mark(), pos: p.mark().pos - 1 });
    const literal = parseNegatedExpr(p, start);
    return { ...literal, negated: false };
  }
  // Braces after `not` are the explicit body, never a set or object term: `not ({1, 2})` negates the set.
  if (p.at('{')) {
    p.next();
    const body = p.parseBody('}');
    return { kind: 'And', text: p.text(start), left: body, right: [], negated: true, with: [] };
  }
  return parseNegatedExpr(p, start);
}

function parseNegatedExpr(p, start) {
  let term = tryCommaIn(p, p.parseTerm());
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm();
    term = {
      kind: 'Call', text: p.text(start), fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, right], target: null, infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNegated);

// The envs under which a negated literal holds: the incoming env, once, when the literal under the negation has
// no env at all. Only the first inner env is asked for, so an inner iteration stops as soon as it answers.
function* evalNot(literal, env) {
  const inner = literal.kind === 'Not' && Array.isArray(literal.body)
    ? evalBody(literal.body, env)
    : evalLiteral({ ...literal, negated: false }, env);
  const it = inner[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineNode('Not', evalNot);
// The evaluation core answers a negated literal itself, in a reduced way; this leaf's stands in front of it.
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));

// The variable names under `node`, a call's function name and a comprehension's interior aside: those bind
// nothing here (a comprehension's captured variables are read, never bound, by the term).
function namesIn(node, out = new Set()) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) namesIn(item, out);
    return out;
  }
  if (node.kind === 'Var') {
    if (!node.name.startsWith('_$') && node.name !== 'data' && node.name !== 'input') out.add(node.name);
    return out;
  }
  if (node.kind?.endsWith('Compr')) return out;
  for (const [field, value] of Object.entries(node)) {
    if (field !== 'fn' && field !== 'target' && field !== 'text') namesIn(value, out);
  }
  return out;
}

// The names `literal` declares, which are new variables from there on rather than bindings of an outer one.
function declaredIn(literal) {
  if (literal.kind === 'Some') return new Set(literal.vars.map((v) => v.name));
  const term = literal.kind === 'Expr' ? literal.term : null;
  if (term?.kind === 'Call' && term.infix === ':=') return namesIn(term.args[0]);
  return new Set();
}

// `body` with each negated literal moved behind the later literals that bind its variables, when no earlier
// literal already mentions them. Conjunction is order-free for the values; only binding order is at stake.
function reorder(body) {
  for (let i = 0; i < body.length; i += 1) {
    if (!body[i].negated) continue;
    const wanted = namesIn(body[i]);
    const earlier = new Set(body.slice(0, i).flatMap((lit) => [...namesIn(lit)]));
    let to = i;
    for (let j = i + 1; j < body.length; j += 1) {
      const declared = declaredIn(body[j]);
      if ([...namesIn(body[j])].some((name) => wanted.has(name) && !earlier.has(name) && !declared.has(name))) to = j;
    }
    if (to > i) {
      const [lit] = body.splice(i, 1);
      body.splice(to, 0, lit);
      i -= 1;
    }
  }
  return body;
}

// Every body of the program: rule bodies and their else chains, the query, and the bodies nested in terms and
// literals (comprehensions, `every`, `and`/`or` operands).
function reorderProgram(program) {
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (Array.isArray(node.body)) reorder(node.body);
    if (Array.isArray(node.left)) reorder(node.left);
    if (Array.isArray(node.right)) reorder(node.right);
    for (const [field, value] of Object.entries(node)) if (field !== 'target') visit(value);
  };
  visit(program.modules);
  reorder(program.query);
  visit(program.query);
}

// A body the core's unsafe check refuses only for the order above is OPA's to accept: reorder, then run the
// checks the refusal cut short (the call kinds and the refs) before letting the compile go on.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.unsafeVar || program.tree === null) return false;
  reorderProgram(program);
  const unsafe = [];
  checkUnsafe(program.modules, program.tree, program.query, unsafe);
  // A wildcard inside a negation binds there and nowhere else (`not input.xs[_] = a`); the unsafe check counts
  // it as a variable the body must produce, which no body can. That refusal alone is not OPA's.
  const wild = (e) => /^var _(\$\d+)? is unsafe$/.test(e.message);
  if (unsafe.length > 0 && !unsafe.every(wild)) return false;
  const errors = [];
  checkCalls(program.modules, program.tree, program.query, errors, 'kinds');
  if (errors.length === 0) checkRefs(program.modules, program.tree, program.query, errors);
  if (errors.length > 0) throw compileErrors(errors);
  return true;
});

// Inside a comprehension or an `every` body the unsafe check does not look, but the binding order is the same.
afterStages((program) => reorderProgram(program));
