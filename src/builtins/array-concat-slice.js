// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// OPA's array.concat joins its two array operands in order. array.slice takes the elements from the start index
// up to but excluding the stop index, with both indices clamped into [0, count(array)]: a negative index does not
// count from the end, it clamps to 0, so slice([1, 2, 3, 4, 5], -4, -1) and any start at or past the clamped stop
// give []. The indices are OPA's IntOperand: a non-number is "must be number but got <type>", and a number that
// is not an integer in Go's int range is "must be integer number but got floating-point number" (OPA's words even
// for an integer too large for an int).

import { decimalOf, toBigInt } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

const MAX_INT = 9223372036854775807n;
const MIN_INT = -9223372036854775808n;

// The integer value of a slice index operand, as a bigint, or OPA's operand error.
function intOperand(pos, value) {
  operandOf('array.slice', pos, value, 'number');
  // Past 19 digits of magnitude no value fits a Go int, and toBigInt need not build it to know.
  const n = decimalOf(value).exp <= 19n ? toBigInt(value) : null;
  if (n === null || n > MAX_INT || n < MIN_INT) {
    throw operandError('array.slice', pos, 'must be integer number but got floating-point number');
  }
  return n;
}

const clampIndex = (n, length) => (n < 0n ? 0 : n > BigInt(length) ? length : Number(n));

function arrayConcat([a, b]) {
  operandOf('array.concat', 1, a, 'array');
  operandOf('array.concat', 2, b, 'array');
  return arrayOf([...a, ...b]);
}

function arraySlice([arr, start, stop]) {
  operandOf('array.slice', 1, arr, 'array');
  const from = clampIndex(intOperand(2, start), arr.length);
  const to = clampIndex(intOperand(3, stop), arr.length);
  return arrayOf(arr.slice(from, to));
}

defineBuiltin('array.concat', { fn: arrayConcat });
defineBuiltin('array.slice', { fn: arraySlice });
