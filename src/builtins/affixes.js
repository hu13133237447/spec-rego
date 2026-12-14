// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in
// DESIGN.md "Leaves".
//
// startswith and endswith answer whether the first string begins or ends with the second; the empty affix
// matches every string, the empty string included. The strings.any_*_match builtins take, on each side, a
// single string, an array of strings or a set of strings, and answer whether any string on the left begins
// (or ends) with any affix on the right; an empty collection on either side matches nothing. Both operands
// are checked whole, left then right, before any matching: a bad element errors even when an earlier affix
// already matched. A wrong operand is the eval_type_error `strings.any_prefix_match: operand 1 must be one
// of {string, set, array} but got <type>` (that order), and a non-string element is `operand 1 must be
// array of strings but got array containing <type>`, or the set form of the same words.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isString } from '../core/value.js';

function affix(name, test) {
  return ([s, affixText]) => {
    operandOf(name, 1, s, 'string');
    operandOf(name, 2, affixText, 'string');
    return test(s, affixText);
  };
}

// One side of an any_*_match call as an array of strings, checked whole.
function stringsOf(name, pos, value) {
  if (isString(value)) return [value];
  operandOf(name, pos, value, 'string', 'set', 'array');
  const items = isArray(value) ? value : value.values();
  for (const item of items) {
    if (!isString(item)) throw operandElementError(name, pos, value, item, 'string');
  }
  return items;
}

function anyMatch(name, test) {
  return ([strings, affixes]) => {
    const left = stringsOf(name, 1, strings);
    const right = stringsOf(name, 2, affixes);
    return left.some((s) => right.some((a) => test(s, a)));
  };
}

const starts = (s, a) => s.startsWith(a);
const ends = (s, a) => s.endsWith(a);

defineBuiltin('startswith', { fn: affix('startswith', starts) });
defineBuiltin('endswith', { fn: affix('endswith', ends) });
defineBuiltin('strings.any_prefix_match', { fn: anyMatch('strings.any_prefix_match', starts) });
defineBuiltin('strings.any_suffix_match', { fn: anyMatch('strings.any_suffix_match', ends) });
