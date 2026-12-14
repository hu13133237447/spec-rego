// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinMax and builtinMin (v1/topdown/aggregates.go) fold an array's or a set's elements by ast.Compare,
// the total order of values (core/value.js's compare), so mixed types order by type first, as L015-compare's
// operators do. An empty array or set is undefined, not an error: the builtin returns undefined and the call
// yields nothing. Of equal elements the first one met stands (only a strictly greater, or smaller, element
// replaces it), so max([3.50, 3.5]) is the element as written first. Any other operand is the eval_type_error
// `<name>: operand 1 must be one of {array, set} but got <type>`; operandOf builds it in OPA's words.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';

function extreme(name, value, sign) {
  operandOf(name, 1, value, 'array', 'set');
  const items = isArray(value) ? value : value.values();
  let best;
  for (const item of items) {
    if (best === undefined || compare(item, best) === sign) best = item;
  }
  return best;
}

defineBuiltin('max', { fn: ([value]) => extreme('max', value, 1) });
defineBuiltin('min', { fn: ([value]) => extreme('min', value, -1) });
