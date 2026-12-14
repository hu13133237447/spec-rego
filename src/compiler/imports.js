// L016-imports: Imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports
// (`rego.v1`, `future.keywords.*`), their compile errors (DESIGN.md "Compile stages"). This is the first
// stage: it checks every module's imports and resolves each alias to its ref. A `data` alias is resolved
// by the modules stage, which builds the rule tree it points into; an `input` alias is resolved here, by
// writing the ref it names wherever the alias is used, so the stages after this one see `input.…` itself.
// A local declared in a body, a rule's argument, or a nested scope's own declaration shadows the alias
// there, as it shadows a `data` import, and those uses are left as the variable they are.
//
// The no-op imports name no document: `rego.v1`, `rego.v2` and `future.keywords` with an optional keyword
// (`in`, `every`, `if`, `contains`, `not`, `and`, `or`) are accepted and bind nothing, save that the
// parser has already read `and` and `or` by them. Any other `future.…` or `rego.…` path, an alias on a
// no-op import, `rego.v1` beside a `future.keywords` import it already implies, and a segment of a
// `data` or `input` path that is no string are the parser's errors in OPA, and are reported as such. Two
// imports of one name are OPA's compile error, `import must not shadow <the first import>`, and an import
// whose name is `data` or `input` but whose path is not that document shadows it likewise.

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { compareStrings, isString } from '../core/value.js';

const FUTURE_KEYWORDS = new Set(['in', 'every', 'if', 'contains', 'not', 'and', 'or']);
const IMPLIED_BY_V1 = new Set(['in', 'every', 'if', 'contains']);
const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const parseError = (message) => regoError(CODES.parse, message);
const compileError = (message) => compileErrors([{ code: CODES.compile, message }]);

// The segments of an import path as strings, or null when a segment is no string scalar.
function segmentsOf(imp) {
  const segments = [];
  for (const seg of imp.path.path) {
    if (seg.kind !== 'Scalar' || !isString(seg.value)) return null;
    segments.push(seg.value);
  }
  return segments;
}

// An import as OPA writes it: `import data.foo.bar`, a segment that is no plain name bracketed, the alias.
function importText(imp, segments) {
  const head = imp.path.head.name;
  const path = head + segments.map((seg) => (IDENT.test(seg) ? `.${seg}` : `[${textOf(seg)}]`)).join('');
  return `import ${path}${imp.alias === null ? '' : ` as ${imp.alias}`}`;
}

// What an import is: {kind: 'data'|'input', name, segments} for a document import, {kind: 'noop', implied}
// for a no-op one (`implied` the future keyword it names, or null). The import errors are thrown here.
function classify(imp) {
  const head = imp.path.head.name;
  const segments = segmentsOf(imp);
  if (head === 'future' || head === 'rego') {
    const keyword = head === 'future' && segments?.[0] === 'keywords' ? segments[1] ?? null : undefined;
    const valid = head === 'future'
      ? segments !== null && segments[0] === 'keywords' && segments.length <= 2
        && (keyword === null || FUTURE_KEYWORDS.has(keyword))
      : segments !== null && segments.length === 1 && (segments[0] === 'v1' || segments[0] === 'v2');
    if (!valid) throw parseError(`unexpected import path: ${imp.text}`);
    if (imp.alias !== null) throw parseError(`import ${head}.${segments.join('.')} must not have an alias`);
    return { kind: 'noop', version: head === 'rego' ? segments[0] : null, keyword: keyword ?? null };
  }
  if (segments === null) throw parseError(`unexpected import path: ${imp.text}`);
  if (imp.alias === 'data' || imp.alias === 'input') {
    throw parseError(`unexpected import alias: ${imp.alias}`);
  }
  const name = imp.alias ?? (segments.length > 0 ? segments[segments.length - 1] : head);
  if ((name === 'data' || name === 'input') && !(head === name && segments.length === 0)) {
    throw compileError(`import must not shadow ${name}`);
  }
  return { kind: head, name, segments };
}

// One module's imports checked: the document imports by name, the input ones among them for resolving.
function checkModule(mod) {
  const byName = new Map();
  const inputAliases = new Map();
  let version = null;
  const future = [];
  for (const imp of mod.imports ?? []) {
    const found = classify(imp);
    if (found.kind === 'noop') {
      if (found.version !== null) {
        if (version !== null && version !== found.version) {
          throw parseError(`import rego.${found.version} must not be used with import rego.${version}`);
        }
        version = found.version;
      } else future.push(found.keyword);
      continue;
    }
    const first = byName.get(found.name);
    if (first !== undefined) throw compileError(`import must not shadow ${first}`);
    byName.set(found.name, importText(imp, found.segments));
    if (found.kind === 'input' && found.name !== 'input') inputAliases.set(found.name, found.segments);
  }
  if (version === 'v1' && future.some((keyword) => keyword === null || IMPLIED_BY_V1.has(keyword))) {
    throw parseError('import rego.v1 must not be used with import future.keywords');
  }
  if (version === 'v2' && future.length > 0) {
    throw parseError('import rego.v2 must not be used with import future.keywords');
  }
  return inputAliases;
}

// The names a pattern term declares: a variable, an array's items, an object's values.
function patternNames(term, out = []) {
  if (term?.kind === 'Var') out.push(term.name);
  else if (term?.kind === 'ArrayTerm') for (const item of term.items) patternNames(item, out);
  else if (term?.kind === 'ObjectTerm') for (const [, value] of term.entries) patternNames(value, out);
  return out;
}

// The locals a body's own literals declare, which shadow an import alias in the whole body.
function declaredNames(body) {
  const names = new Set();
  for (const literal of body) {
    if (literal.kind === 'Some') for (const v of literal.vars) names.add(v.name);
    else if (literal.kind === 'SomeIn') {
      for (const term of [literal.key, literal.value]) for (const name of patternNames(term)) names.add(name);
    } else if (literal.kind === 'Expr' && literal.term?.kind === 'Call' && literal.term.infix === ':=') {
      for (const name of patternNames(literal.term.args[0])) names.add(name);
    }
  }
  return names;
}

// The ref an input alias use stands for, with `extra` segments after the imported path.
function inputRef(segments, extra, text) {
  const scalar = (value) => ({ kind: 'Scalar', value, text: IDENT.test(value) ? value : textOf(value) });
  return {
    kind: 'Ref', text, head: { kind: 'Var', name: 'input', text: 'input' },
    path: [...segments.map(scalar), ...extra],
  };
}

// `term` with every unshadowed input alias in it written as the ref it names. A pattern's variables are
// declarations, never alias uses; the rest of a pattern is read as a term.
function rewriteTerm(term, aliases, shadowed, pattern = false) {
  if (term === null || typeof term !== 'object') return term;
  const aliasOf = (name) => (shadowed.has(name) ? undefined : aliases.get(name));
  switch (term.kind) {
    case 'Var': {
      const segments = pattern ? undefined : aliasOf(term.name);
      return segments === undefined ? term : inputRef(segments, [], term.text);
    }
    case 'Ref': {
      const path = term.path.map((seg) => rewriteTerm(seg, aliases, shadowed));
      if (term.head.kind === 'Var') {
        const segments = aliasOf(term.head.name);
        if (segments !== undefined) return inputRef(segments, path, term.text);
        return { ...term, path };
      }
      return { ...term, head: rewriteTerm(term.head, aliases, shadowed), path };
    }
    case 'Call':
      return {
        ...term,
        fn: rewriteTerm(term.fn, aliases, shadowed),
        args: term.args.map((arg, i) => rewriteTerm(arg, aliases, shadowed, pattern && i === 0)),
      };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((item) => rewriteTerm(item, aliases, shadowed, pattern)) };
    case 'ObjectTerm':
      return {
        ...term,
        entries: term.entries.map(([k, v]) => [
          rewriteTerm(k, aliases, shadowed), rewriteTerm(v, aliases, shadowed, pattern),
        ]),
      };
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const inner = new Set([...shadowed, ...declaredNames(term.body)]);
      const out = { ...term, body: rewriteBody(term.body, aliases, shadowed) };
      for (const field of ['term', 'key', 'value']) {
        if (term[field]) out[field] = rewriteTerm(term[field], aliases, inner);
      }
      return out;
    }
    case 'Template':
      return {
        ...term,
        parts: term.parts.map((part) => (typeof part === 'string' ? part : rewriteTerm(part, aliases, shadowed))),
      };
    default:
      return term;
  }
}

function rewriteLiteral(literal, aliases, shadowed) {
  const withMods = (literal.with ?? []).map((mod) => ({
    target: rewriteTerm(mod.target, aliases, shadowed),
    value: rewriteTerm(mod.value, aliases, shadowed),
  }));
  const out = { ...literal, with: withMods };
  if (literal.kind === 'Expr') {
    const assign = literal.term?.kind === 'Call' && literal.term.infix === ':=';
    out.term = assign
      ? {
        ...literal.term,
        fn: rewriteTerm(literal.term.fn, aliases, shadowed),
        args: [
          rewriteTerm(literal.term.args[0], aliases, shadowed, true),
          rewriteTerm(literal.term.args[1], aliases, shadowed),
        ],
      }
      : rewriteTerm(literal.term, aliases, shadowed);
  } else if (literal.kind === 'SomeIn') {
    out.domain = rewriteTerm(literal.domain, aliases, shadowed);
    for (const field of ['key', 'value']) {
      if (literal[field]) out[field] = rewriteTerm(literal[field], aliases, shadowed, true);
    }
  } else if (literal.kind === 'Every') {
    out.domain = rewriteTerm(literal.domain, aliases, shadowed);
    const inner = new Set([...shadowed, ...patternNames(literal.key), ...patternNames(literal.value)]);
    out.body = rewriteBody(literal.body, aliases, inner);
    for (const field of ['key', 'value']) {
      if (literal[field]) out[field] = rewriteTerm(literal[field], aliases, shadowed, true);
    }
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    out.left = rewriteBody(literal.left, aliases, shadowed);
    out.right = rewriteBody(literal.right, aliases, shadowed);
  } else if (Array.isArray(literal.body)) {
    out.body = rewriteBody(literal.body, aliases, shadowed);
  }
  return out;
}

function rewriteBody(body, aliases, shadowed) {
  const inner = new Set([...shadowed, ...declaredNames(body)]);
  return body.map((literal) => rewriteLiteral(literal, aliases, inner));
}

function rewriteRule(rule, aliases) {
  const shadowed = new Set([
    ...(rule.args ?? []).flatMap((arg) => patternNames(arg)),
    ...declaredNames(rule.body),
  ]);
  rule.ref = { ...rule.ref, path: rule.ref.path.map((seg) => rewriteTerm(seg, aliases, shadowed)) };
  if (rule.key) rule.key = rewriteTerm(rule.key, aliases, shadowed);
  if (rule.value) rule.value = rewriteTerm(rule.value, aliases, shadowed);
  const argNames = new Set((rule.args ?? []).flatMap((arg) => patternNames(arg)));
  rule.body = rewriteBody(rule.body, aliases, argNames);
  if (rule.else) rewriteRule(rule.else, aliases);
}

/** resolveImports(program): the `imports` stage: every alias resolved to its ref, the import errors. */
export function resolveImports(program) {
  const ordered = program.modules
    .map((mod, i) => ({ mod, name: `module-${i}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name));
  for (const { mod } of ordered) {
    const aliases = checkModule(mod);
    if (aliases.size > 0) for (const rule of mod.rules) rewriteRule(rule, aliases);
  }
}

defineStage('imports', resolveImports);
