// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in DESIGN.md "Leaves".
//
// OPA's builtinObjectUnion/builtinObjectUnionN (v1/topdown/objects.go): object.union(a, b) merges two
// objects recursively -- a key in both whose values are both objects merges those values the same way,
// and every other conflict is won by b, the right-hand object. object.union_n folds an array of objects
// left to right with the same merge, so the last object wins a conflict; the empty array is the empty
// object. Operands must be objects (union_n's an array, each element an object, checked in array order),
// else the eval_type_error operandOf builds, at operand 1 for union_n's elements as for its array.
// Keys are matched by value; of two equal keys the left one's spelling stands. The merge runs on an
// explicit stack, so nesting depth is not the call stack's.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, isObject, keyOf, objectOf } from '../core/value.js';

// One merge frame: the two objects, their keys united as [key, left value, right value, in left, in
// right], how far the walk has got, the pairs gathered, and the key a nested merge is answering for.
function frameOf(a, b) {
  const byKey = new Map();
  for (const [k, v] of a.entries()) byKey.set(keyOf(k), [k, v, undefined, true, false]);
  for (const [k, v] of b.entries()) {
    const row = byKey.get(keyOf(k));
    if (row === undefined) byKey.set(keyOf(k), [k, undefined, v, false, true]);
    else {
      row[2] = v;
      row[4] = true;
    }
  }
  return { rows: [...byKey.values()], i: 0, pairs: [], pending: null };
}

function merge(a, b) {
  const stack = [frameOf(a, b)];
  let result;
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.i >= frame.rows.length) {
      result = objectOf(frame.pairs);
      stack.pop();
      if (stack.length > 0) stack[stack.length - 1].pairs.push([stack[stack.length - 1].pending, result]);
      continue;
    }
    const [k, left, right, inLeft, inRight] = frame.rows[frame.i];
    frame.i += 1;
    if (inLeft && inRight && isObject(left) && isObject(right)) {
      frame.pending = k;
      stack.push(frameOf(left, right));
    } else {
      frame.pairs.push([k, inRight ? right : left]);
    }
  }
  return result;
}

function objectUnion([a, b]) {
  operandOf('object.union', 1, a, 'object');
  operandOf('object.union', 2, b, 'object');
  return merge(a, b);
}

function objectUnionN([arr]) {
  operandOf('object.union_n', 1, arr, 'array');
  let result = EMPTY_OBJECT;
  for (const elem of arr) {
    operandOf('object.union_n', 1, elem, 'object');
    result = merge(result, elem);
  }
  return result;
}

defineBuiltin('object.union', { fn: objectUnion });
defineBuiltin('object.union_n', { fn: objectUnionN });
