// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// array.reverse is its array operand back to front. array.flatten splices each element that is itself an array
// into the result in place, one level only: a non-array element stands as it is, and an array nested inside a
// spliced array stays nested, so flatten([[[1]], 2]) is [[1], 2], not [1, 2]. Neither changes its operand.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function arrayReverse([arr]) {
  operandOf('array.reverse', 1, arr, 'array');
  return arrayOf([...arr].reverse());
}

function arrayFlatten([arr]) {
  operandOf('array.flatten', 1, arr, 'array');
  const out = [];
  for (const item of arr) {
    if (isArray(item)) out.push(...item);
    else out.push(item);
  }
  return arrayOf(out);
}

defineBuiltin('array.reverse', { fn: arrayReverse });
defineBuiltin('array.flatten', { fn: arrayFlatten });
