// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "The parser" and "Evaluation"). The value is
// an array of the head term's value under every env the body holds in, in the order the body gives them:
// duplicates stand, and an env under which the head is undefined contributes nothing. A body that never holds
// is the empty array, never undefined, so a comprehension is always defined.
//
// Scope: the body's variables are the comprehension's own. A variable bound around it is captured and read as
// it stands (`x = 1; [y | y = x]` is `[1]`, and `[x | x = 2]` there is `[]`); a variable declared in the body
// by `:=`, `some` or `some … in` is a new local shadowing the outer name; a variable first bound in the body
// by unification or iteration is local too, because the envs the body binds are the comprehension's and only
// the head's values leave it. Nothing a comprehension binds is bound after it.

import { afterStages } from '../core/compile.js';
import { Env } from '../core/env.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

// `[first | body]`: the `[` is `open`, the first element and the `|` are read, the body and the `]` are this
// leaf's. A `|` that turns out to be the set-union operator (`[a | b, c]`) fails here as a parse error at the
// comma, and the collections leaf that handed over reads the list instead.
function parseArrayCompr(p, first, open) {
  const body = p.parseBody(']');
  if (body.length === 0) p.fail('expected expression');
  return { kind: 'ArrayCompr', text: p.text(open), term: first, body };
}

defineSyntax('comprehension', 'array', parseArrayCompr);

// The names a pattern term declares: itself, an array's items, an object's values.
function patternNames(term, out = []) {
  if (term?.kind === 'Var') out.push(term.name);
  else if (term?.kind === 'ArrayTerm') for (const item of term.items) patternNames(item, out);
  else if (term?.kind === 'ObjectTerm') for (const [, value] of term.entries) patternNames(value, out);
  return out;
}

// The locals the body's own literals declare, which shadow an outer binding of the same name.
function declaredNames(body) {
  const names = new Set();
  for (const literal of body) {
    if (literal.kind === 'Some') for (const v of literal.vars) names.add(v.name);
    else if (literal.kind === 'SomeIn') {
      for (const term of [literal.key, literal.value]) for (const name of patternNames(term)) names.add(name);
    } else if (literal.kind === 'Expr' && literal.term?.kind === 'Call' && literal.term.infix === ':=') {
      for (const name of patternNames(literal.term.args[0])) names.add(name);
    }
  }
  return names;
}

// `env` with the declared locals unbound, so they start as the new variables they are.
function scoped(env, names) {
  if (names.size === 0) return env;
  const kept = new Map();
  for (let frame = env.frame; frame !== null; frame = frame.next) {
    if (!names.has(frame.name) && !kept.has(frame.name)) kept.set(frame.name, frame.value);
  }
  let out = new Env(env.ctx);
  for (const [name, value] of [...kept].reverse()) out = out.bind(name, value);
  return out;
}

function* evalArrayCompr(node, env) {
  const inner = scoped(env, declaredNames(node.body));
  const values = [];
  for (const bound of evalBody(node.body, inner)) {
    for (const [value] of evaluate(node.term, bound)) values.push(value);
  }
  yield [arrayOf(values), env];
}

defineNode('ArrayCompr', evalArrayCompr);

// A head variable the body declares (`[q | q := 2]` in a package that also defines `q`) is resolved by the
// modules stage as the rule it shadows, because the head is resolved outside the body's locals. Written as a
// bare name and declared in the body, it is the local: put the variable back.
function restoreHead(node) {
  const declared = declaredNames(node.body);
  const visit = (term) => {
    if (term === null || typeof term !== 'object' || typeof term.kind !== 'string') return term;
    if (term.kind === 'Ref' && term.head.kind === 'Var' && term.head.name === 'data'
      && declared.has(term.text) && term.path.at(-1)?.value === term.text) {
      return { kind: 'Var', name: term.text, text: term.text };
    }
    for (const [field, value] of Object.entries(term)) {
      if (field === 'target' || field === 'fn') continue;
      term[field] = Array.isArray(value)
        ? value.map((item) => (Array.isArray(item) ? item.map(visit) : visit(item)))
        : visit(value);
    }
    return term;
  };
  node.term = visit(node.term);
}

afterStages((program) => {
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (node.kind === 'ArrayCompr') restoreHead(node);
    for (const [field, value] of Object.entries(node)) if (field !== 'target') visit(value);
  };
  visit(program.modules);
  visit(program.query);
});
