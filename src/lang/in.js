// L023-in: Membership: `x in xs` and `k, v in xs` over arrays, objects, sets and other values (DESIGN.md
// "The parser" and "Evaluation"). The value is a boolean: whether some entry of the collection is the
// element (member_2: an array's element, an object's value, a set's member), or the key-and-value pair
// (member_3: an array's index and element, an object's key and value, a set's member twice). A collection
// that is no array, object or set has no entries, so the value is false; an undefined element or collection
// is undefined, no value at all.
//
// A pattern with unbound variables on the left binds them, entry by entry, as iteration does: `x in [1, 2]`
// binds x to 1 and to 2, `k, v in {"a": 1}` binds both, and a composite pattern destructures each entry.
// The safety check of the modules stage does not know a membership binds its left side, so a program it
// refuses for that alone is checked again with each membership read as the binding it is, and let through
// when nothing else is unsafe. `some … in` is the same membership with its variables declared (the
// membership group), so its literal is answered here too: the declared variables are new locals, bound
// entry by entry.

import { checkCalls } from '../compiler/modules/calls.js';
import { checkRefs } from '../compiler/modules/refs.js';
import { checkUnsafe } from '../compiler/modules/safety.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { Env } from '../core/env.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { defineSyntax } from '../core/registry.js';
import { entriesOf } from '../core/rule-values.js';
import { INFIX } from '../core/syntax.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';
import { makeBuiltinRef } from '../parser/expr.js';

const POWER = INFIX.in.power + 1;

// The token `term` starts at, found by its text ending where the token before the operator ends; the
// operator token itself, when the term's text is not the source's.
function startToken(p, term, operator) {
  const before = p.peek(-2);
  if (before === undefined) return operator;
  const start = before.end - term.text.length;
  for (let n = 2; ; n += 1) {
    const tok = p.peek(-n);
    if (tok === undefined || tok.start < start) return operator;
    if (tok.start === start) return tok;
  }
}

function memberCall(p, start, name, args) {
  return { kind: 'Call', text: p.text(start), fn: makeBuiltinRef(name), args, target: null, infix: 'in' };
}

// `left in xs`, and the `k, v in xs` the parser core hands over with the comma read: the second term and
// the `in` are this leaf's, and no `in` there answers null so the core backs out. A membership may chain
// (`k, v in xs in ys` is `(k, v in xs) in ys`); the plain form's chain is the parser core's loop.
function parseIn(p, left, operator) {
  const start = startToken(p, left, operator);
  if (operator.value === ',') {
    const value = p.parseTerm(POWER);
    if (!p.at('in')) return null;
    p.next();
    let term = memberCall(p, start, 'internal.member_3', [left, value, p.parseTerm(POWER)]);
    while (p.at('in')) {
      p.next();
      term = memberCall(p, start, 'internal.member_2', [term, p.parseTerm(POWER)]);
    }
    return term;
  }
  return memberCall(p, start, 'internal.member_2', [left, p.parseTerm(POWER)]);
}

defineSyntax('infix', 'in', parseIn);

// The names a pattern term binds: a variable, an array's items, an object's values.
function patternNames(term, out = []) {
  if (term?.kind === 'Var') out.push(term.name);
  else if (term?.kind === 'ArrayTerm') for (const item of term.items) patternNames(item, out);
  else if (term?.kind === 'ObjectTerm') for (const [, value] of term.entries) patternNames(value, out);
  return out;
}

const isCollection = (value) => isArray(value) || isObject(value) || isSet(value);

// The [boolean, env] pairs of a membership call: true under each env an entry binds the left side in, and
// false once when no entry does and both sides are defined. An output argument, when the call is written
// with one, is matched against the boolean instead.
function* memberValues(call, env) {
  const arity = call.target.name === 'internal.member_3' ? 3 : 2;
  if (call.args.length !== arity && call.args.length !== arity + 1) return;
  const patterns = call.args.slice(0, arity - 1);
  const domainTerm = call.args[arity - 1];
  const output = call.args[arity] ?? null;
  for (const [domain, domainEnv] of evaluate(domainTerm, env)) {
    const entries = isCollection(domain) ? entriesOf(domain) : [];
    const binds = patterns.some((term) => patternNames(term).some((name) => !domainEnv.isBound(name)));
    let matched = false;
    if (binds) {
      for (const [key, value] of entries) {
        const wanted = arity === 3 ? [key, value] : [value];
        let envs = [domainEnv];
        for (let i = 0; i < patterns.length; i += 1) {
          envs = envs.flatMap((e) => [...match(patterns[i], wanted[i], e)]);
        }
        for (const e of envs) {
          matched = true;
          yield* emit(true, output, e);
        }
      }
      if (!matched) yield* emit(false, output, domainEnv);
    } else {
      // Nothing to bind: the left side's own values decide, one boolean for each of them.
      let tuples = [[[], domainEnv]];
      for (const term of patterns) {
        tuples = tuples.flatMap(([values, e]) => [...evaluate(term, e)].map(([v, e2]) => [[...values, v], e2]));
      }
      for (const [values, e] of tuples) {
        const found = entries.some(([key, value]) => (arity === 3
          ? equal(key, values[0]) && equal(value, values[1])
          : equal(value, values[0])));
        yield* emit(found, output, e);
      }
    }
  }
}

function* emit(value, output, env) {
  if (output === null) yield [value, env];
  else for (const e of match(output, value, env)) yield [true, e];
}

const isMember = (term) => term?.kind === 'Call' && term.target?.kind === 'builtin'
  && (term.target.name === 'internal.member_2' || term.target.name === 'internal.member_3');

function* memberEnvs(call, env) {
  for (const [value, e] of memberValues(call, env)) if (value === true) yield e;
}

// No special is registered for the two membership builtins: the core reads a special call as a statement
// that only holds or not, while a membership is a term whose false a lone query expression shows
// (`1 in [2]` answers false), so the intercepts below are its whole evaluation.

// The evaluation core answers a membership itself, as a plain boolean of ground operands; this leaf's
// stands in front of it, as a term and as a literal.
intercept('node', 'Call', (call, env, next) => (isMember(call) ? memberValues(call, env) : next()));
intercept('literal', 'Expr', (literal, env, next) => (isMember(literal.term) ? memberEnvs(literal.term, env) : next()));

// `some x in xs` and `some k, v in xs`: the declared variables start unbound, whatever stood outside, and
// each entry of the domain binds them by matching. A domain that is no collection binds nothing.
function* evalSomeIn(literal, env) {
  const names = new Set([...patternNames(literal.key), ...patternNames(literal.value)]);
  const kept = new Map();
  for (let frame = env.frame; frame !== null; frame = frame.next) {
    if (!names.has(frame.name) && !kept.has(frame.name)) kept.set(frame.name, frame.value);
  }
  let inner = new Env(env.ctx);
  for (const [name, value] of [...kept].reverse()) inner = inner.bind(name, value);
  for (const [domain, e] of evaluate(literal.domain, inner)) {
    if (!isCollection(domain)) continue;
    for (const [key, value] of entriesOf(domain)) {
      const keyEnvs = literal.key ? match(literal.key, key, e) : [e];
      for (const e1 of keyEnvs) yield* match(literal.value, value, e1);
    }
  }
}

intercept('literal', 'SomeIn', (literal, env) => evalSomeIn(literal, env));

// A membership read as the binding it is, for the safety check alone: a call whose output pattern is the
// left side, over the domain, which the check counts as producing those variables and requiring the
// domain's. Every membership of the program is swapped for one, the check runs, and the swap is undone.
function safetyForm(call) {
  const arity = call.target.name === 'internal.member_3' ? 3 : 2;
  const bound = call.args.slice(0, arity - 1);
  if (call.args.length > arity) bound.push(call.args[arity]);
  return {
    kind: 'Call', text: call.text, fn: makeBuiltinRef('count'), infix: null,
    args: [call.args[arity - 1], { kind: 'ArrayTerm', text: call.text, items: bound }],
    target: { kind: 'builtin', name: 'count' },
  };
}

function swapMemberships(node, undo) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item, i) => {
      if (isMember(item)) {
        undo.push(() => { node[i] = item; });
        node[i] = safetyForm(item);
      } else swapMemberships(item, undo);
    });
    return;
  }
  for (const [field, value] of Object.entries(node)) {
    if (field === 'target' || field === 'fn') continue;
    if (isMember(value)) {
      undo.push(() => { node[field] = value; });
      node[field] = safetyForm(value);
    } else swapMemberships(value, undo);
  }
}

onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.unsafeVar || program.tree === null) return false;
  const undo = [];
  swapMemberships(program.modules, undo);
  swapMemberships(program.query, undo);
  if (undo.length === 0) return false;
  const unsafe = [];
  checkUnsafe(program.modules, program.tree, program.query, unsafe);
  for (const restore of undo.reverse()) restore();
  if (unsafe.length > 0) throw compileErrors(unsafe);
  const errors = [];
  checkCalls(program.modules, program.tree, program.query, errors, 'kinds');
  if (errors.length === 0) checkRefs(program.modules, program.tree, program.query, errors);
  if (errors.length > 0) throw compileErrors(errors);
  return true;
});
