// L051-object-remove-filter: object.remove, object.filter. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinObjectRemove/builtinObjectFilter (v1/topdown/objects.go) work on the top level only:
// object.remove(object, keys) is the object without the named keys, object.filter(object, keys) is the
// object with only the named keys; nested values are never touched, and a named key the object does not
// hold changes nothing. `keys` is a set or array of keys of any type, or an object, of which only the keys
// are used and the values ignored. The first operand must be an object and the second one of
// {object, set, array} -- in that order in OPA's message, whatever the catalogue's declaration order --
// else the eval_type_error operandOf builds. Keys are matched by value, so 1 names the key 1.0.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, keyOf, objectOf } from '../core/value.js';

function keySet(name, obj, keys) {
  operandOf(name, 1, obj, 'object');
  operandOf(name, 2, keys, 'object', 'set', 'array');
  const named = isObject(keys) ? keys.keys() : isArray(keys) ? keys : keys.values();
  return new Set(named.map(keyOf));
}

function objectRemove([obj, keys]) {
  const drop = keySet('object.remove', obj, keys);
  return objectOf(obj.entries().filter(([k]) => !drop.has(keyOf(k))));
}

function objectFilter([obj, keys]) {
  const keep = keySet('object.filter', obj, keys);
  return objectOf(obj.entries().filter(([k]) => keep.has(keyOf(k))));
}

defineBuiltin('object.remove', { fn: objectRemove });
defineBuiltin('object.filter', { fn: objectFilter });
