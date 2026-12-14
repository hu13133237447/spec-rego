// L027-set-compr: Set comprehensions `{t | body}` (DESIGN.md "The parser" and "Evaluation"). The value is the
// set of the head term's values under every env the body holds in: equal values are one element, the first
// spelling of them stands, and the set iterates in OPA's total order of values (core/value.js), whatever order
// the body produced them in. An env under which the head is undefined contributes nothing, and a body that
// never holds is the empty set, never undefined.
//
// Scope is a comprehension's own, as for an array comprehension: a variable bound around it is captured and
// read as it stands, a variable the body declares by `:=`, `some` or `some … in` shadows the outer name, and
// a variable first bound in the body is local to it. Only the set leaves; nothing it binds is bound after it.

import { afterStages } from '../core/compile.js';
import { Env } from '../core/env.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

// `{first | body}`: the `{` is `open`, the first element and the `|` are read, the body and the `}` are this
// leaf's. Braces that turn out to be a set or object term fail here as a parse error, and the collections leaf
// that handed over reads them instead.
function parseSetCompr(p, first, open) {
  const body = p.parseBody('}');
  if (body.length === 0) p.fail('expected expression');
  return { kind: 'SetCompr', text: p.text(open), term: first, body };
}

defineSyntax('comprehension', 'set', parseSetCompr);

// Every name `term` declares as a pattern: a variable, an array's items, an object's values.
function declaredBy(term, into) {
  if (term?.kind === 'Var') into.add(term.name);
  else if (term?.kind === 'ArrayTerm') term.items.forEach((item) => declaredBy(item, into));
  else if (term?.kind === 'ObjectTerm') term.entries.forEach(([, value]) => declaredBy(value, into));
}

// The locals declared by the body's own literals.
function bodyLocals(body) {
  const names = new Set();
  for (const literal of body) {
    if (literal.kind === 'Some') literal.vars.forEach((v) => names.add(v.name));
    else if (literal.kind === 'SomeIn') [literal.key, literal.value].forEach((term) => declaredBy(term, names));
    else if (literal.kind === 'Expr' && literal.term?.infix === ':=') declaredBy(literal.term.args[0], names);
  }
  return names;
}

function* evalSetCompr(node, env) {
  const locals = bodyLocals(node.body);
  let inner = env;
  if (locals.size > 0) {
    const seen = new Set();
    const kept = [];
    for (let frame = env.frame; frame !== null; frame = frame.next) {
      if (!locals.has(frame.name) && !seen.has(frame.name)) {
        seen.add(frame.name);
        kept.push(frame);
      }
    }
    inner = new Env(env.ctx);
    for (const frame of kept.reverse()) inner = inner.bind(frame.name, frame.value);
  }
  const values = [];
  for (const bound of evalBody(node.body, inner)) {
    for (const [value] of evaluate(node.term, bound)) values.push(value);
  }
  yield [setOf(values), env];
}

defineNode('SetCompr', evalSetCompr);

// The modules stage resolves a head variable outside the body's locals, so a name the body declares that is
// also a rule of the package (`{q | q := 2}` beside a rule `q`) arrives as that rule's ref. A bare name
// declared in the body is the local variable, and is put back as one.
afterStages((program) => {
  const fixHead = (node) => {
    const locals = bodyLocals(node.body);
    const walk = (term) => {
      if (term === null || typeof term !== 'object' || typeof term.kind !== 'string') return term;
      const shadowed = term.kind === 'Ref' && term.head.name === 'data' && locals.has(term.text)
        && term.path.at(-1)?.value === term.text;
      if (shadowed) return { kind: 'Var', name: term.text, text: term.text };
      for (const field of Object.keys(term)) {
        if (field === 'target' || field === 'fn') continue;
        const value = term[field];
        term[field] = Array.isArray(value)
          ? value.map((item) => (Array.isArray(item) ? item.map(walk) : walk(item)))
          : walk(value);
      }
      return term;
    };
    node.term = walk(node.term);
  };
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.kind === 'SetCompr') fixHead(node);
    for (const [field, value] of Object.entries(node)) if (field !== 'target') visit(value);
    return undefined;
  };
  visit(program.modules);
  visit(program.query);
});
