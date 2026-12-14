// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (v1/topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) take any value:
// the is_* family answers whether the operand is of that one type -- a set is not an object, an object is not a
// set, the empty set is a set -- and type_name answers OPA's name of the operand's type (ast.ValueName, here
// core/value.js's typeName). The catalogue declares every operand `any`, so none of these ever throws.

import { defineBuiltin } from '../core/registry.js';
import { isArray, isBoolean, isNumber, isObject, isSet, isString, typeName } from '../core/value.js';

defineBuiltin('is_array', { fn: ([value]) => isArray(value) });
defineBuiltin('is_boolean', { fn: ([value]) => isBoolean(value) });
defineBuiltin('is_null', { fn: ([value]) => value === null });
defineBuiltin('is_number', { fn: ([value]) => isNumber(value) });
defineBuiltin('is_object', { fn: ([value]) => isObject(value) });
defineBuiltin('is_set', { fn: ([value]) => isSet(value) });
defineBuiltin('is_string', { fn: ([value]) => isString(value) });
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
