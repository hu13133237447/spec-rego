// L032-declarations: Declaration errors: a variable assigned twice, referenced before its `:=`, declared
// twice (DESIGN.md "Compile stages"). A body is a scope: a name a literal declares there, by `:=`, by
// `some` or by `some … in`, is a new local of that body, and OPA refuses a second declaration of it and
// any reference to it above its declaration, in OPA's words: `var x assigned above` when a `:=` came
// first, `var x declared above` when a `some` or a `some … in` did, and `var x referenced above` when
// the name was only read. A comprehension's body, an `every`'s body and an `and`/`or` operand are scopes
// of their own, so a declaration there shadows an outer name rather than colliding with it, and a
// reference there to a name the scope does not declare is a reference in the scope around it. An
// `every`'s variables are declared in its body, and a rule's arguments in its body, so declaring either
// again there is refused likewise. A pattern of a `some … in` or an `every` is a match, not a
// declaration of each variable in it, so `[x, x]` there declares x once.
//
// The modules stage runs before this one and already refuses a second declaration in a rule's or the
// query's own body; what it does not see is a reference above a declaration and every nested scope. Its
// safety and type checks are OPA's later stages, so when one of those refuses a program this stage's
// errors are asked for first, as the assignment leaf asks its own.

import { catalogueEntry } from '../core/catalogue.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { compareStrings } from '../core/value.js';

const fail = (message) => {
  throw compileErrors([{ code: CODES.compile, message }]);
};

const isWildcard = (name) => name.startsWith('_$');
const isRootRef = (term) => term?.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var'
  && (term.head.name === 'data' || term.head.name === 'input');

// The names a pattern term declares: a variable, an array's items, an object's values, a root document.
function patternNames(term, out = []) {
  if (term?.kind === 'Var') out.push(term.name);
  else if (isRootRef(term)) out.push(term.head.name);
  else if (term?.kind === 'ArrayTerm') for (const item of term.items) patternNames(item, out);
  else if (term?.kind === 'ObjectTerm') for (const [, value] of term.entries) patternNames(value, out);
  return out;
}

// A scope: the names declared in it and how, the names read in it while undeclared there, and the names
// bound in it by iteration or an output argument, which are the scope's own and no reference outside it.
const newScope = (predeclared = new Map()) => (
  { declared: new Map(predeclared), referenced: new Set(), bound: new Set() });

function reference(scope, name) {
  if (!isWildcard(name) && !scope.declared.has(name)) scope.referenced.add(name);
}

// A reference in a nested scope to a name this scope has not declared yet is a reference here.
function absorb(scope, nested) {
  for (const name of nested.referenced) if (!nested.bound.has(name)) reference(scope, name);
}

function declare(scope, name, how) {
  if (isWildcard(name)) return;
  const before = scope.declared.get(name);
  if (before === 'arg') fail(`arg ${name} redeclared`);
  if (before !== undefined) fail(`var ${name} ${before} above`);
  if (scope.referenced.has(name)) fail(`var ${name} referenced above`);
  scope.declared.set(name, how);
}

// A `:=` target: each variable in it declared in turn, so a name twice in the pattern is assigned above;
// an object pattern's keys and any other term in it are references.
function declareTarget(term, scope) {
  if (term.kind === 'Var') declare(scope, term.name, 'assigned');
  else if (isRootRef(term)) declare(scope, term.head.name, 'assigned');
  else if (term.kind === 'ArrayTerm') for (const item of term.items) declareTarget(item, scope);
  else if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) {
      references(key, scope);
      declareTarget(value, scope);
    }
  } else references(term, scope);
}

// A `some … in` or `every` pattern: its variables declared once each, the rest of it references.
function declarePattern(term, scope) {
  for (const name of new Set(patternNames(term))) declare(scope, name, 'declared');
  patternReferences(term, scope);
}

function patternReferences(term, scope) {
  if (term === null || term === undefined || term.kind === 'Var' || isRootRef(term)) return;
  if (term.kind === 'ArrayTerm') for (const item of term.items) patternReferences(item, scope);
  else if (term.kind === 'ObjectTerm') {
    for (const [key, value] of term.entries) {
      references(key, scope);
      patternReferences(value, scope);
    }
  } else references(term, scope);
}

// The references a term makes in `scope`, nested scopes checked as they are met.
function references(term, scope) {
  if (term === null || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Var':
      reference(scope, term.name);
      return;
    case 'Ref': {
      if (term.head.kind === 'Var') {
        const { name } = term.head;
        if (name !== 'data' && name !== 'input') reference(scope, name);
        else if (term.path.length === 0) reference(scope, name);
        // A bare name the modules stage resolved to its rule or import is still a reference to the name.
        else if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(term.text) && term.path.at(-1)?.value === term.text) {
          reference(scope, term.text);
        }
      } else references(term.head, scope);
      for (const seg of term.path) {
        if (seg.kind === 'Var') scope.bound.add(seg.name);
        references(seg, scope);
      }
      return;
    }
    case 'Call': {
      const fn = term.fn;
      if (fn.kind === 'Ref' && fn.head.kind === 'Var' && fn.path.length === 0
        && catalogueEntry(fn.head.name) === undefined) reference(scope, fn.head.name);
      const name = term.target?.kind === 'builtin' ? term.target.name : null;
      if (name === 'internal.member_2' || name === 'internal.member_3') {
        for (const arg of term.args.slice(0, -1)) for (const bound of patternNames(arg)) scope.bound.add(bound);
      } else if (name !== null && term.args.length === catalogueEntry(name).arity + 1) {
        for (const bound of patternNames(term.args.at(-1))) scope.bound.add(bound);
      }
      for (const arg of term.args) references(arg, scope);
      return;
    }
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) references(item, scope);
      return;
    case 'ObjectTerm':
      for (const [key, value] of term.entries) {
        references(key, scope);
        references(value, scope);
      }
      return;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': {
      const nested = checkBody(term.body);
      for (const field of ['term', 'key', 'value']) if (term[field]) references(term[field], nested);
      absorb(scope, nested);
      return;
    }
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') references(part, scope);
      return;
    default:
  }
}

function checkLiteral(literal, scope) {
  for (const mod of literal.with ?? []) references(mod.value, scope);
  if (literal.kind === 'Some') {
    for (const v of literal.vars) declare(scope, v.name, 'declared');
  } else if (literal.kind === 'SomeIn') {
    references(literal.domain, scope);
    if (literal.key) declarePattern(literal.key, scope);
    declarePattern(literal.value, scope);
  } else if (literal.kind === 'Every') {
    references(literal.domain, scope);
    const predeclared = new Map();
    for (const term of [literal.key, literal.value]) {
      for (const name of patternNames(term)) if (!isWildcard(name)) predeclared.set(name, 'declared');
    }
    absorb(scope, checkBody(literal.body, predeclared));
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    absorb(scope, checkBody(literal.left));
    absorb(scope, checkBody(literal.right));
  } else if (Array.isArray(literal.body)) {
    absorb(scope, checkBody(literal.body));
  } else if (literal.kind === 'Expr' && literal.term?.kind === 'Call' && literal.term.infix === ':=') {
    references(literal.term.args[1], scope);
    declareTarget(literal.term.args[0], scope);
  } else if (literal.kind === 'Expr') {
    references(literal.term, scope);
  }
}

// A body's scope checked, with `predeclared` names (a rule's arguments, an `every`'s variables) in it.
function checkBody(body, predeclared) {
  const scope = newScope(predeclared);
  for (const literal of body) checkLiteral(literal, scope);
  return scope;
}

function checkRule(rule) {
  const predeclared = new Map();
  for (const arg of rule.args ?? []) {
    for (const name of patternNames(arg)) if (!isWildcard(name)) predeclared.set(name, 'arg');
  }
  checkBody(rule.body, predeclared);
  if (rule.else) checkRule(rule.else);
}

/** checkDeclarations(program): the `declarations` stage: the rego_compile_error of each misused local. */
export function checkDeclarations(program) {
  const ordered = program.modules
    .map((mod, i) => ({ mod, name: `module-${i}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name));
  for (const { mod } of ordered) for (const rule of mod.rules) checkRule(rule);
  checkBody(program.query);
}

defineStage('declarations', checkDeclarations);

// OPA rewrites the locals before it looks for unsafe variables, undefined functions or recursion: a
// program this stage refuses is refused by it, whatever the modules stage's later checks say of it.
const LATER = new Set([CODES.unsafeVar, CODES.type, CODES.recursion]);

onStageError((stage, error, program) => {
  if (stage === 'modules' && LATER.has(error?.code) && program.tree !== null) checkDeclarations(program);
});
