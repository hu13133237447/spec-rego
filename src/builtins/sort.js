// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinSort (v1/topdown/builtins.go) answers an array of the operand's elements in ast.Compare order, the
// total order of values (core/value.js's compare): by type first (null < boolean < number < string < array <
// object < set), then within the type. An array keeps its duplicates; a set becomes the array of its elements,
// which core/value.js already iterates in that order. The operand itself is never changed: the sorted copy is a
// new frozen array (arrayOf), and the sort is stable, so equal elements keep their written order. Any other
// operand is the eval_type_error `sort: operand 1 must be one of {array, set} but got <type>`; operandOf builds
// it in OPA's words.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';

function sort([value]) {
  operandOf('sort', 1, value, 'array', 'set');
  const items = isArray(value) ? value : value.values();
  return arrayOf([...items].sort(compare));
}

defineBuiltin('sort', { fn: sort });
