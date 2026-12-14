// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in DESIGN.md
// "Leaves".
//
// lower and upper are Go's strings.ToLower and strings.ToUpper: each code point is mapped on its own by
// Go's simple (one code point to one code point) case map, never by a full mapping and never with context.
// So upper("ß") is "ß", not "SS"; lower("İ") is "İ", not "i" plus a combining dot; upper("ﬀ") is "ﬀ"; and
// lower("ΟΣ") is "οσ", the final sigma of a whole-string lowercasing never appearing, because Σ maps to σ
// wherever it stands. JavaScript's per-code-point toLowerCase/toUpperCase give the full mapping, so a
// result of more than one code point is refused and the code point stands as it is -- which is Go's answer
// for every such code point but the Greek ones with a ypogegrammeni, whose simple uppercase is one code
// point (ᾀ to ᾈ, ᾳ to ᾼ, and their kin) while the full mapping spells the iota out; those are mapped
// explicitly below. strings.reverse reverses the code points, combining marks and all: the keycap sequence
// "2", variation selector, combining enclosing keycap reverses to keycap, selector, "2".
//
// A non-string operand is the eval_type_error `<name>: operand 1 must be string but got <type>`; for
// strings.reverse OPA's name in that message is the bare `reverse`, not `strings.reverse`.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// The simple uppercase of a Greek code point with a ypogegrammeni, where the full mapping is two code
// points: U+1F80-U+1F87, U+1F90-U+1F97 and U+1FA0-U+1FA7 rise by 8, and ᾳ, ῃ, ῳ rise to ᾼ, ῌ, ῼ.
function greekUpper(point) {
  const cp = point.codePointAt(0);
  if ((cp >= 0x1f80 && cp <= 0x1f87) || (cp >= 0x1f90 && cp <= 0x1f97) || (cp >= 0x1fa0 && cp <= 0x1fa7)) {
    return String.fromCodePoint(cp + 8);
  }
  if (cp === 0x1fb3) return '\u1fbc';
  if (cp === 0x1fc3) return '\u1fcc';
  if (cp === 0x1ff3) return '\u1ffc';
  return null;
}

function mapped(name, map) {
  return ([s]) => {
    operandOf(name, 1, s, 'string');
    return [...s].map(map).join('');
  };
}

// Go's simple case map of one code point, by way of JavaScript's full one: a full mapping of one code
// point is the simple mapping, and one of more is no simple mapping at all, so the code point stands.
function simple(point, full) {
  const mappedPoint = full(point);
  return [...mappedPoint].length === 1 ? mappedPoint : point;
}

function lowerPoint(point) {
  return simple(point, (p) => p.toLowerCase());
}

function upperPoint(point) {
  return greekUpper(point) ?? simple(point, (p) => p.toUpperCase());
}

function reverse([s]) {
  operandOf('reverse', 1, s, 'string');
  return [...s].reverse().join('');
}

defineBuiltin('lower', { fn: mapped('lower', lowerPoint) });
defineBuiltin('upper', { fn: mapped('upper', upperPoint) });
defineBuiltin('strings.reverse', { fn: reverse });
