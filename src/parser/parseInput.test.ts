import { describe, expect, it } from 'vitest';
import {
  hasPhpstanTypeAliases,
  parseCheckerInput,
  type ParsedCheckerEntry,
  type ParsedCheckerEntryError,
  type ParsedCheckerEntryOk,
} from './parseInput.ts';

function expectOk(entry: ParsedCheckerEntry): ParsedCheckerEntryOk {
  expect(entry.ok).toBe(true);
  if (!entry.ok) {
    throw entry.error;
  }
  return entry;
}

function expectErr(entry: ParsedCheckerEntry): ParsedCheckerEntryError {
  expect(entry.ok).toBe(false);
  if (entry.ok) {
    throw new Error('expected parse error entry');
  }
  return entry;
}

function assignsIsStyleNamesForPlainTypes(): void {
  const entries = parseCheckerInput('int string').map((e) => expectOk(e));
  expect(entries.map((e) => e.functionName)).toEqual(['isInt', 'isString']);
  expect(entries.every((e) => e.aliasName === null)).toBe(true);
  expect(hasPhpstanTypeAliases(entries)).toBe(false);
}

function assignsAliasNamesForPhpstanType(): void {
  const entries = parseCheckerInput('/** @phpstan-type Foo int */');
  expect(entries).toHaveLength(1);
  const first = expectOk(entries[0]);
  expect(first.aliasName).toBe('Foo');
  expect(first.functionName).toBe('isFoo');
  expect(first.docType).toBe('Foo');
  expect(hasPhpstanTypeAliases(entries)).toBe(true);
}

function dedupesIdenticalPlainTypes(): void {
  const entries = parseCheckerInput('int int').map((e) => expectOk(e));
  expect(entries.map((e) => e.functionName)).toEqual(['isInt', 'isInt']);
}

function disambiguatesCollidingProposedNames(): void {
  const entries = parseCheckerInput(`/**
 * @phpstan-type Int int
 */
int`).map((e) => expectOk(e));
  expect(entries[0].functionName).toBe('isInt');
  expect(entries[1].functionName).toBe('isInt_2');
}

function disambiguatesCaseCollidingAliasFunctionNames(): void {
  const entries = parseCheckerInput(`/**
 * @phpstan-type FOO int
 * @phpstan-type foo string
 */`).map((e) => expectOk(e));
  expect(entries.map((e) => e.aliasName)).toEqual(['FOO', 'foo']);
  expect(entries[0].functionName).toBe('isFOO');
  expect(entries[1].functionName).toBe('isFoo_2');
}

function keepsAliasReferencesCaseSensitive(): void {
  const entries = parseCheckerInput(`/**
 * @phpstan-type Test int
 */
test TEST`).map((e) => expectOk(e));
  expect(entries).toHaveLength(3);
  expect(entries[0].aliasName).toBe('Test');
  expect(entries[1].ast).toEqual({ kind: 'named', name: 'test' });
  expect(entries[2].ast).toEqual({ kind: 'named', name: 'TEST' });

  const resolved = parseCheckerInput(
    `/**
 * @phpstan-type Test int
 */
Test`,
    { resolveAliases: true },
  ).map((e) => expectOk(e));
  expect(resolved[1].ast).toEqual({ kind: 'keyword', keyword: 'int' });
}

function recordsDocblockTypeParseErrorsAtAbsolutePositions(): void {
  const source = `array<int>
array<string|int>
/** @phpstan-type Example int| */`;
  const typeBody = 'int|';
  const expectedPos = source.indexOf(typeBody) + typeBody.length;
  const entries = parseCheckerInput(source);
  expect(entries).toHaveLength(3);
  expect(entries[0].ok).toBe(true);
  expect(entries[1].ok).toBe(true);
  const failed = expectErr(entries[2]);
  expect(failed.error).toEqual(
    expect.objectContaining({
      name: 'ParseError',
      expressionIndex: 2,
      pos: expectedPos,
    }),
  );
}

function propagatesParseFailureToDependentAliasesOnly(): void {
  const source = `/**
 * @phpstan-type Good int
 * @phpstan-type Bad array{
 * @phpstan-type UsesBad array{x: Bad}
 * @phpstan-type UsesGood array{g: Good}
 */`;
  const entries = parseCheckerInput(source, { resolveAliases: true });
  expect(entries).toHaveLength(4);
  expect(entries[0].ok).toBe(true);
  expectErr(entries[1]);
  const usesBad = expectErr(entries[2]);
  expect(usesBad.error.message).toContain('"Bad"');
  const usesGood = expectOk(entries[3]);
  expect(usesGood.functionName).toBe('isUsesGood');
}

describe('parseCheckerInput', () => {
  it('assigns is-style names for plain types', assignsIsStyleNamesForPlainTypes);
  it('assigns alias names for @phpstan-type', assignsAliasNamesForPhpstanType);
  it('dedupes identical plain types to one function name', dedupesIdenticalPlainTypes);
  it(
    'disambiguates colliding proposed names with a counter',
    disambiguatesCollidingProposedNames,
  );
  it(
    'disambiguates case-colliding alias function names',
    disambiguatesCaseCollidingAliasFunctionNames,
  );
  it(
    'keeps @phpstan-type alias references case-sensitive',
    keepsAliasReferencesCaseSensitive,
  );
  it(
    'records docblock type parse errors at absolute input positions without aborting siblings',
    recordsDocblockTypeParseErrorsAtAbsolutePositions,
  );
  it(
    'propagates parse failures to dependent aliases while keeping unrelated aliases valid',
    propagatesParseFailureToDependentAliasesOnly,
  );
});
