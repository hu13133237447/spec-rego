// L059-search: contains, indexof, indexof_n, strings.count (code point indices). Its row is in DESIGN.md
// "Leaves".
//
// contains answers whether the second string occurs in the first; the empty string occurs everywhere, the
// empty string included. indexof answers the code point index of the first occurrence, or -1, and
// indexof_n the array of the code point indices of every non-overlapping occurrence, left to right, so
// indexof_n("aaa", "aa") is [0]. Indices count code points, never UTF-16 units or bytes: the cake in
// "🍧🍨🧁🍰🍮" is at index 4. An empty search string is not an index at all in OPA: indexof and indexof_n
// throw the eval_builtin_error `<name>: empty search character`. strings.count counts the non-overlapping
// occurrences, as Go's strings.Count does, with the empty search string counting one more than the number
// of code points: strings.count("dummy", "") is 6 and strings.count("", "") is 1. Operands are checked
// left to right before the empty-search check; a non-string is the eval_type_error `<name>: operand <pos>
// must be string but got <type>`.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

function operands(name, s, search) {
  operandOf(name, 1, s, 'string');
  operandOf(name, 2, search, 'string');
}

function contains([s, search]) {
  operands('contains', s, search);
  return s.includes(search);
}

function indexOf([s, search]) {
  operands('indexof', s, search);
  if (search === '') throw builtinError('indexof', 'empty search character');
  const at = s.indexOf(search);
  return num(at === -1 ? -1 : [...s.slice(0, at)].length);
}

function indexOfN([s, search]) {
  operands('indexof_n', s, search);
  if (search === '') throw builtinError('indexof_n', 'empty search character');
  const indices = [];
  let from = 0;
  let counted = 0;
  let points = 0;
  for (;;) {
    const at = s.indexOf(search, from);
    if (at === -1) return arrayOf(indices.map(num));
    points += [...s.slice(counted, at)].length;
    indices.push(points);
    from = at + search.length;
    counted = at;
  }
}

function count([s, search]) {
  operands('strings.count', s, search);
  if (search === '') return num([...s].length + 1);
  let found = 0;
  let from = 0;
  for (;;) {
    const at = s.indexOf(search, from);
    if (at === -1) return num(found);
    found += 1;
    from = at + search.length;
  }
}

defineBuiltin('contains', { fn: contains });
defineBuiltin('indexof', { fn: indexOf });
defineBuiltin('indexof_n', { fn: indexOfN });
defineBuiltin('strings.count', { fn: count });
