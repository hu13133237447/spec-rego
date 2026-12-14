// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (Go's unicode.IsSpace). Its
// row is in DESIGN.md "Leaves".
//
// trim, trim_left and trim_right are Go's strings.Trim and its one-sided forms: the second operand is a
// cutset, a set of code points, and every leading (or trailing, or both) code point in it is removed, in
// any order and any number; an empty cutset removes nothing. trim_prefix and trim_suffix remove the second
// operand once, as a whole string, when the first begins or ends with it, and otherwise leave it alone.
// trim_space is Go's strings.TrimSpace: it removes leading and trailing code points Go's unicode.IsSpace
// accepts, which is '\t', '\n', '\v', '\f', '\r', ' ', U+0085 and U+00A0 in Latin-1, and the Unicode
// White_Space code points above it (U+1680, U+2000-U+200A, U+2028, U+2029, U+202F, U+205F, U+3000). That
// set is not JavaScript's trim set: Go keeps U+FEFF, which JavaScript removes, and removes U+0085, which
// JavaScript keeps, so the set is written out here. Operands are checked left to right; a non-string is
// the eval_type_error `<name>: operand <pos> must be string but got <type>`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// The code points of Go's unicode.IsSpace: see the header.
const SPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

// `s` with the leading code points `cut` accepts removed when `left` holds, and the trailing ones when
// `right` holds.
function trimmed(s, cut, left, right) {
  const points = [...s];
  let start = 0;
  let stop = points.length;
  while (left && start < stop && cut(points[start])) start += 1;
  while (right && stop > start && cut(points[stop - 1])) stop -= 1;
  return points.slice(start, stop).join('');
}

function cutsetTrim(name, left, right) {
  return ([s, cutset]) => {
    operandOf(name, 1, s, 'string');
    operandOf(name, 2, cutset, 'string');
    const cut = new Set(cutset);
    return trimmed(s, (point) => cut.has(point), left, right);
  };
}

function trimPrefix([s, prefix]) {
  operandOf('trim_prefix', 1, s, 'string');
  operandOf('trim_prefix', 2, prefix, 'string');
  return s.startsWith(prefix) ? s.slice(prefix.length) : s;
}

function trimSuffix([s, suffix]) {
  operandOf('trim_suffix', 1, s, 'string');
  operandOf('trim_suffix', 2, suffix, 'string');
  return s.endsWith(suffix) ? s.slice(0, s.length - suffix.length) : s;
}

function trimSpace([s]) {
  operandOf('trim_space', 1, s, 'string');
  return trimmed(s, (point) => SPACE.has(point.codePointAt(0)), true, true);
}

defineBuiltin('trim', { fn: cutsetTrim('trim', true, true) });
defineBuiltin('trim_left', { fn: cutsetTrim('trim_left', true, false) });
defineBuiltin('trim_right', { fn: cutsetTrim('trim_right', false, true) });
defineBuiltin('trim_prefix', { fn: trimPrefix });
defineBuiltin('trim_suffix', { fn: trimSuffix });
defineBuiltin('trim_space', { fn: trimSpace });
