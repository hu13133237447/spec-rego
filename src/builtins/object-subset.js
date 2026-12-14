// L053-object-subset: object.subset. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinObjectSubset (v1/topdown/subset.go): object.subset(super, sub) answers whether sub is a
// subset of super. Two objects: every key of sub is in super, and the values are equal or themselves in
// the subset relation -- recursively for two objects, two sets or two arrays, but not for an array over a
// set, which nested is simply not a subset. Two sets: every element of sub is in super, by exact value,
// with no recursion into the elements. Two arrays: sub occurs in super as one contiguous run, element by
// element. An array over a set: OPA counts the elements of super (duplicates included) that the set
// holds, and answers true once that count reaches the set's size -- so [1, 1] holds {1, 2} as a subset,
// as OPA's arraySetSubset counts it. Any other pairing, scalars included, is the eval_type_error
// `object.subset: both arguments object.subset must be of the same type or array and set`; non-strict,
// that leaves the call undefined, which is how the mixed cases read as false.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

function setSubset(superSet, subSet) {
  return subSet.values().every((v) => superSet.has(v));
}

// sub as a contiguous run of super, OPA's naive search: on a mismatch the run restarts one element on.
function arraySubset(superArr, subArr) {
  if (subArr.length > superArr.length) return false;
  for (let start = 0; start + subArr.length <= superArr.length; start += 1) {
    if (subArr.every((v, i) => equal(superArr[start + i], v))) return true;
  }
  return subArr.length === 0;
}

function arraySetSubset(superArr, subSet) {
  let unmatched = subSet.size;
  for (const v of superArr) {
    if (unmatched === 0) break;
    if (subSet.has(v)) unmatched -= 1;
  }
  return unmatched === 0;
}

// Two objects, with the recursion over nested object values on an explicit stack.
function objectSubset(superObj, subObj) {
  const stack = [[superObj, subObj]];
  while (stack.length > 0) {
    const [sup, sub] = stack.pop();
    for (const [k, subValue] of sub.entries()) {
      if (!sup.has(k)) return false;
      const superValue = sup.get(k);
      if (equal(superValue, subValue)) continue;
      if (isObject(superValue) && isObject(subValue)) stack.push([superValue, subValue]);
      else if (isSet(superValue) && isSet(subValue)) {
        if (!setSubset(superValue, subValue)) return false;
      } else if (isArray(superValue) && isArray(subValue)) {
        if (!arraySubset(superValue, subValue)) return false;
      } else return false;
    }
  }
  return true;
}

function objectSubsetBuiltin([sup, sub]) {
  if (isObject(sup) && isObject(sub)) return objectSubset(sup, sub);
  if (isSet(sup) && isSet(sub)) return setSubset(sup, sub);
  if (isArray(sup) && isArray(sub)) return arraySubset(sup, sub);
  if (isArray(sup) && isSet(sub)) return arraySetSubset(sup, sub);
  throw regoError(
    CODES.evalType,
    'object.subset: both arguments object.subset must be of the same type or array and set',
  );
}

defineBuiltin('object.subset', { fn: objectSubsetBuiltin });
