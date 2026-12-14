// L065-json-marshal: json.marshal: Go's encoding of a value. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinJSONMarshal (v1/topdown/encoding.go) is Go's encoding/json Marshal of ast.JSON(value):
// a set is an array in compare() order, an object a JSON object whose keys are sorted as strings, a
// non-string key written as the JSON text of the key (of two keys landing on one output key, the one
// later in compare() order stands), and a number as its exact text, as json.Number keeps it. Strings
// take Go's escaping, HTML escaping included: `"` and `\`, \n \r \t, other control characters and DEL as
// \u00xx, `<`, `>` and `&` as \u003c, \u003e and \u0026, U+2028 and U+2029 as \u2028 and \u2029, and a
// lone surrogate as \ufffd; every other character stands as itself. No operand is ever refused: the
// catalogue declares it `any`. The walk is an explicit stack, as src/result.js's jsonOf is, so nesting
// depth is not the call stack's; only a non-string key's own text is marshalled by a nested call.

import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isNumber, isObject, isSet, isString } from '../core/value.js';

const ESCAPES = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '<': '\\u003c', '>': '\\u003e', '&': '\\u0026' };

function goQuote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (ESCAPES[ch] !== undefined) out += ESCAPES[ch];
    else if (cp < 0x20 || cp === 0x7f) out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else if (cp === 0x2028 || cp === 0x2029) out += `\\u${cp.toString(16)}`;
    else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
    else out += ch;
  }
  return `${out}"`;
}

function scalarText(value) {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (isNumber(value)) return value.text;
  if (isString(value)) return goQuote(value);
  return null;
}

function pushSeq(stack, items) {
  stack.push(']');
  for (let i = items.length - 1; i >= 0; i -= 1) {
    stack.push({ v: items[i] });
    if (i > 0) stack.push(',');
  }
}

function pushObject(stack, obj) {
  const byOutKey = new Map();
  for (const [k, v] of obj.entries()) byOutKey.set(isString(k) ? k : marshal(k), v);
  const pairs = [...byOutKey.entries()].sort((a, b) => compareStrings(a[0], b[0]));
  stack.push('}');
  for (let i = pairs.length - 1; i >= 0; i -= 1) {
    stack.push({ v: pairs[i][1] }, `${goQuote(pairs[i][0])}:`);
    if (i > 0) stack.push(',');
  }
}

// marshal(value): the JSON text json.marshal writes for `value`.
export function marshal(value) {
  const fast = scalarText(value);
  if (fast !== null) return fast;
  const parts = [];
  const stack = [{ v: value }];
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item === 'string') {
      parts.push(item);
      continue;
    }
    const v = item.v;
    const s = scalarText(v);
    if (s !== null) parts.push(s);
    else if (isArray(v)) {
      parts.push('[');
      pushSeq(stack, v);
    } else if (isSet(v)) {
      parts.push('[');
      pushSeq(stack, v.values());
    } else if (isObject(v)) {
      parts.push('{');
      pushObject(stack, v);
    }
  }
  return parts.join('');
}

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
