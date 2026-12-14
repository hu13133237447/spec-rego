// L028-object-compr: Object comprehensions `{k: v | body}` (DESIGN.md "The parser" and "Evaluation"). The
// value is the object of the head key's and value's values under every env the body holds in: an env under
// which the key or the value is undefined contributes nothing, and a body that never holds is the empty
// object, never undefined, so a comprehension is always defined. One key given two different values is
// OPA's conflict, `object keys must be unique` (eval_conflict_error); the same value twice is one entry,
// under the first spelling of the key.
//
// Scope is a comprehension's own, as for an array comprehension: a variable bound around it is captured and
// read as it stands, a variable the body declares by `:=`, `some` or `some … in` shadows the outer name, and
// a variable first bound in the body is local to it. Only the object leaves; nothing it binds is bound
// after it.

import { afterStages } from '../core/compile.js';
import { Env } from '../core/env.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { addUnique } from '../core/rule-values.js';
import { objectOf } from '../core/value.js';

// `{key: value | body}`: the `{` is `open`, the first entry and the `|` are read, the body and the `}` are
// this leaf's. Braces that turn out to be an object term fail here as a parse error, and the collections
// leaf that handed over reads them instead.
function parseObjectCompr(p, first, open) {
  const [key, value] = first;
  const body = p.parseBody('}');
  if (body.length === 0) p.fail('expected expression');
  return { kind: 'ObjectCompr', text: p.text(open), key, value, body };
}

defineSyntax('comprehension', 'object', parseObjectCompr);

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

function* evalObjectCompr(node, env) {
  const inner = scoped(env, declaredNames(node.body));
  const byKey = new Map();
  for (const bound of evalBody(node.body, inner)) {
    for (const [key, keyEnv] of evaluate(node.key, bound)) {
      for (const [value] of evaluate(node.value, keyEnv)) addUnique(byKey, key, value);
    }
  }
  yield [objectOf(byKey.values()), env];
}

defineNode('ObjectCompr', evalObjectCompr);

// A head variable the body declares (`{q: 1 | q := "a"}` in a package that also defines `q`) is resolved by
// the modules stage as the rule it shadows, because the head is resolved outside the body's locals. Written
// as a bare name and declared in the body, it is the local: put the variable back.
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
  node.key = visit(node.key);
  node.value = visit(node.value);
}

afterStages((program) => {
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (node.kind === 'ObjectCompr') restoreHead(node);
    for (const [field, value] of Object.entries(node)) if (field !== 'target') visit(value);
  };
  visit(program.modules);
  visit(program.query);
});
