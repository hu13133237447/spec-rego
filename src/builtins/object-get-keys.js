// L050-object-get-keys: object.get (a key or a path), object.keys. Its row is in DESIGN.md "Leaves".
//
// object.get(object, key, default) is object[key] when the key is there and the default when it is not; the key
// may be any value but an array, because an array key is a path: each element steps into the value so far, an
// object by that key and an array by that integer index, and a step that cannot be taken (a missing key, an
// index out of range or not an integer, a value that is neither object nor array) gives the default instead of
// an error. The empty path is the object itself. A lookup of an array key itself is the one-element path
// [[...]]. Only the first operand is checked: it must be an object, path or not.
// object.keys is the set of an object's keys, of whatever type they are.

import { decimalOf, toBigInt } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, setOf } from '../core/value.js';

// The value one path step reaches from `current` by `key`, or undefined when the step cannot be taken. No Rego
// value is undefined, so it tells a missing step from a step to any value, null and false included.
function step(current, key) {
  if (isObject(current)) return current.has(key) ? current.get(key) : undefined;
  if (!isArray(current) || !isNumber(key)) return undefined;
  const index = decimalOf(key).exp <= 19n ? toBigInt(key) : null;
  if (index === null || index < 0n || index >= BigInt(current.length)) return undefined;
  return current[Number(index)];
}

function objectGet([obj, key, fallback]) {
  operandOf('object.get', 1, obj, 'object');
  if (!isArray(key)) return obj.has(key) ? obj.get(key) : fallback;
  let current = obj;
  for (const part of key) {
    current = step(current, part);
    if (current === undefined) return fallback;
  }
  return current;
}

function objectKeys([obj]) {
  return setOf(operandOf('object.keys', 1, obj, 'object').keys());
}

defineBuiltin('object.get', { fn: objectGet });
defineBuiltin('object.keys', { fn: objectKeys });
