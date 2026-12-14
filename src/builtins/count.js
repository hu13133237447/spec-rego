// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
//
// OPA's builtinCount (v1/topdown/aggregates.go) answers the length of an array, the number of keys of an object,
// the number of elements of a set, and for a string the number of runes -- code points, never UTF-16 units, as
// DESIGN.md "Values" fixes strings -- so an astral character counts once. Any other operand is the eval_type_error
// `count: operand 1 must be one of {array, object, set, string} but got <type>`, in that order (DESIGN.md
// "Errors"); operandOf builds it in OPA's words. Whether that error is fatal is the evaluator's business.
//
// L005-eval answers this name inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until this
// leaf lands, and that stopgap counts a string in UTF-16 units and leaves a wrongly typed operand undefined
// instead of throwing. Registering the table entry alone would never be reached, so this module also retires the
// name from SIMPLE_BUILTINS: from then on the evaluator's builtin-table path (output argument, strict errors and
// all) calls the function below, which is the form DESIGN.md "Builtins" gives a builtin.

import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('count');

function count([value]) {
  operandOf('count', 1, value, 'array', 'object', 'set', 'string');
  if (isArray(value)) return num(value.length);
  if (isObject(value) || isSet(value)) return num(value.size);
  return num([...value].length);
}

defineBuiltin('count', { fn: count });
