// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves".
//
// concat joins an array's strings in order, or a set's strings in the set's iteration order (DESIGN.md
// "Values": compare order), with the delimiter between them; an empty collection gives "". A delimiter that
// is not a string, a collection that is neither array nor set, and a non-string element are eval_type_errors
// in OPA's words, checked in that order.
//
// split is Go's strings.Split: every non-overlapping occurrence of the delimiter cuts, so a leading or
// trailing delimiter leaves an empty piece and "foo" split on "." is ["foo"]. The empty delimiter cuts
// between code points: "test" gives ["t", "e", "s", "t"] and "" gives [], while "" split on "." is [""].
// strings.split_n is not Go's SplitN (which keeps the remainder in the last piece): it takes the first n
// pieces of the full split for positive n, the last |n| pieces for negative n, and [] for n = 0, so
// split_n("a.b.c.d", ".", 2) is ["a", "b"] and split_n("a.b.c.d", ".", -2) is ["c", "d"]. Its third operand
// is OPA's IntOperand: a non-number is "must be number but got <type>", and a number that is not an integer
// in Go's int range is "must be integer number but got floating-point number", OPA's words even for an
// integer too large for an int.

import { decimalOf, toBigInt } from '../core/number.js';
import { operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isString } from '../core/value.js';

const MAX_INT = 9223372036854775807n;
const MIN_INT = -9223372036854775808n;

function concat([delimiter, collection]) {
  operandOf('concat', 1, delimiter, 'string');
  operandOf('concat', 2, collection, 'array', 'set');
  const items = isArray(collection) ? collection : collection.values();
  for (const item of items) {
    if (!isString(item)) throw operandElementError('concat', 2, collection, item, 'string');
  }
  return items.join(delimiter);
}

// Go's strings.Split(s, delimiter), as an array of pieces.
function splitPieces(s, delimiter) {
  if (delimiter === '') return [...s];
  return s.split(delimiter);
}

function split([s, delimiter]) {
  operandOf('split', 1, s, 'string');
  operandOf('split', 2, delimiter, 'string');
  return arrayOf(splitPieces(s, delimiter));
}

function splitN([s, delimiter, n]) {
  operandOf('strings.split_n', 1, s, 'string');
  operandOf('strings.split_n', 2, delimiter, 'string');
  operandOf('strings.split_n', 3, n, 'number');
  // Past 19 digits of magnitude no value fits a Go int, and toBigInt need not build it to know.
  const count = decimalOf(n).exp <= 19n ? toBigInt(n) : null;
  if (count === null || count > MAX_INT || count < MIN_INT) {
    throw operandError('strings.split_n', 3, 'must be integer number but got floating-point number');
  }
  const pieces = splitPieces(s, delimiter);
  if (count === 0n) return arrayOf([]);
  if (count > 0n) return arrayOf(pieces.slice(0, count > BigInt(pieces.length) ? pieces.length : Number(count)));
  return arrayOf(pieces.slice(count < BigInt(-pieces.length) ? 0 : pieces.length + Number(count)));
}

defineBuiltin('concat', { fn: concat });
defineBuiltin('split', { fn: split });
defineBuiltin('strings.split_n', { fn: splitN });
