import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../cli/args.ts';
import {
  astsWithAliasesInlined,
  collectExampleAliasContext,
} from '../examples/inlineAliases.ts';
import {
  counterexampleExpressions,
  exampleExpressions,
} from '../examples/pack.ts';
import { parseCheckerInput } from '../parser/parseInput.ts';
import { decodeFragmentState } from '../ui/fragmentState.ts';
import { generateChecker } from './index.ts';
import { runGeneratePipeline } from './runPipeline.ts';

function compilesDirectAndMutualRecursiveAliases(): void {
  const source = `/**
 * @phpstan-type Nested array<string, string|Nested>
 * @phpstan-type TreeNode array{name: string, children: list<TreeNode>}
 * @phpstan-type LinkedNode object{value: int, next: LinkedNode|null}
 */`;
  const result = runGeneratePipeline(source, {
    output: 'public_static',
    emitPhpstanTypeAliases: 'top',
  });
  expect(result.failures).toHaveLength(0);
  expect(result.php).toContain('self::isNested(');
  expect(result.php).toContain('self::isTreeNode(');
  expect(result.php).toContain('self::isLinkedNode(');
  expect(astsWithAliasesInlined(result.entries)).toEqual([null, null, null]);
}

function keepsRecursiveCallsWhenResolveAliasesIsEnabled(): void {
  const source = `/**
 * @phpstan-type Label non-empty-string
 * @phpstan-type TreeNode array{name: Label, children: list<TreeNode>}
 */`;
  const result = runGeneratePipeline(source, {
    resolveAliases: true,
    output: 'function',
  });
  expect(result.failures).toHaveLength(0);
  expect(result.php).toContain("is_string($value['name'])");
  expect(result.php).toContain('isTreeNode(');
  expect(result.php).not.toContain("isLabel($value['name'])");
}

function rejectsUnguardedCycleWhileKeepingRecursiveSibling(): void {
  const source = `/**
 * @phpstan-type Bad int|Bad
 * @phpstan-type Nested array<string, string|Nested>
 */`;
  const result = runGeneratePipeline(source);
  expect(result.failures).toHaveLength(1);
  expect(result.failures[0].aliasName).toBe('Bad');
  expect(result.php).toContain('function isNested(mixed $value): bool');
  expect(result.php).not.toContain('isBad');
}

function compilesGenericAliasInstantiationsAndFailsDirectGeneric(): void {
  const source = `/**
 * @phpstan-type Box<T> array{value: T}
 * @phpstan-type Pair<TFirst, TSecond = TFirst> array{TFirst, TSecond}
 * @phpstan-type Tree<T> array{value: T, children: list<Tree<T>>}
 * @phpstan-type IntBox Box<int>
 * @phpstan-type StrPair Pair<string>
 * @phpstan-type IntTree Tree<int>
 */`;
  const result = runGeneratePipeline(source, {
    output: 'function',
    emitPhpstanTypeAliases: 'local',
  });
  expect(result.failures.map((f) => f.aliasName)).toEqual([
    'Box',
    'Pair',
    'Tree',
  ]);
  expect(result.php).toContain('function isIntBox(mixed $value): bool');
  expect(result.php).toContain('function isStrPair(mixed $value): bool');
  expect(result.php).toContain('function isIntTree(mixed $value): bool');
  expect(result.php).toContain("array_key_exists('children', $value)");
  expect(result.php).toContain('isIntTree($item)');
  expect(result.php).not.toContain('return isIntTree($value);');
  expect(result.php).toContain('@phpstan-type Box<T> array{value: T}');
  expect(result.php).toContain('@phpstan-type Tree<T> array{value: T, children: list<Tree<T>>}');
}

function compilesArrayKeyTemplatesAndClassStringMap(): void {
  const scalarKey = generateChecker('array<T of string, T>');
  expect(scalarKey).toContain('foreach ($value as $key => $item)');
  expect(scalarKey).toContain('is_string($key)');
  expect(scalarKey).toContain('$item !== $key');

  const newKey = generateChecker('array<T of class-string<\\stdClass>, new<T>>');
  expect(newKey).toContain('is_a($key, \\stdClass::class, true)');
  expect(newKey).toContain('is_a($item, $key)');

  const classMap = generateChecker('class-string-map<T of \\stdClass, T>');
  expect(classMap).toContain('is_a($key, \\stdClass::class, true)');
  expect(classMap).toContain('is_a($item, $key)');
}

function supportsThreeModeAliasEmissionAndLegacyFragmentAndCli(): void {
  const source = `/**
 * @phpstan-type A int
 * @phpstan-type B array{a: A}
 */`;
  const localPhp = generateChecker(source, { emitPhpstanTypeAliases: 'local' });
  expect(localPhp).toContain(
    '/**\n * @phpstan-type A int\n * @phpstan-assert-if-true A $value\n */',
  );
  expect(localPhp).toContain(
    '/**\n * @phpstan-type A int\n * @phpstan-type B array{a: A}\n * @phpstan-assert-if-true B $value\n */',
  );

  expect(parseCliArgs(['--emit-aliases', 'int']).emitAliases).toBe('top');
  expect(
    parseCliArgs(['--emit-aliases-mode', 'local', 'int']).emitAliases,
  ).toBe('local');
  expect(decodeFragmentState('aliases=1')?.emitAliases).toBe('top');
  expect(decodeFragmentState('aliases=0')?.emitAliases).toBe('none');
  expect(decodeFragmentState('aliases=local')?.emitAliases).toBe('local');
}

function renamesRecursiveSelfCallForMainFunctionNameOverride(): void {
  const php = generateChecker(
    '/** @phpstan-type Nested array<string, string|Nested> */',
    { mainFunctionName: 'checkNested' },
  );
  expect(php).toContain('function checkNested(mixed $value): bool');
  expect(php).toContain('checkNested($item)');
  expect(php).not.toContain('isNested(');
}

function generatesBoundedDepthExamplesForRecursiveAndGenericAliases(): void {
  const entries = parseCheckerInput(`/**
 * @phpstan-type Node<T> array{data: T, children: list<Node<T>>}
 * @phpstan-type StringNode Node<string>
 * @phpstan-type NestedMap array<string, string|NestedMap>
 */`);
  const aliasCtx = collectExampleAliasContext(entries);
  const stringNode = entries[1];
  const nestedMap = entries[2];
  expect(stringNode.ok && nestedMap.ok).toBe(true);
  if (!stringNode.ok || !nestedMap.ok) {
    throw new Error('expected valid entries');
  }
  const nodeExamples = exampleExpressions(stringNode.ast, aliasCtx);
  const nodeNonExamples = counterexampleExpressions(stringNode.ast, aliasCtx);
  expect(nodeExamples.some((e) => e.includes("'children' => []"))).toBe(true);
  expect(nodeExamples.some((e) => e.includes("'children' => [['data' =>"))).toBe(true);
  expect(nodeNonExamples.length).toBeGreaterThan(0);

  const mapExamples = exampleExpressions(nestedMap.ast, aliasCtx);
  expect(mapExamples).toContain('[]');
  expect(mapExamples.some((e) => e.includes(' => '))).toBe(true);
}

describe('PHPStan 2.4+ features', () => {
  it(
    'compiles direct and mutual recursive aliases without throwing on examples',
    compilesDirectAndMutualRecursiveAliases,
  );
  it(
    'inlines non-recursive aliases while keeping recursive calls under resolveAliases',
    keepsRecursiveCallsWhenResolveAliasesIsEnabled,
  );
  it(
    'rejects unguarded cycles per-entry while compiling recursive siblings',
    rejectsUnguardedCycleWhileKeepingRecursiveSibling,
  );
  it(
    'fails direct generic aliases while compiling concrete instantiations',
    compilesGenericAliasInstantiationsAndFailsDirectGeneric,
  );
  it(
    'compiles array-key templates, new<T>, and class-string-map',
    compilesArrayKeyTemplatesAndClassStringMap,
  );
  it(
    'supports none/local/top alias emission, CLI flags, and legacy URL fragments',
    supportsThreeModeAliasEmissionAndLegacyFragmentAndCli,
  );
  it(
    'renames recursive self-calls when mainFunctionName overrides a single entry',
    renamesRecursiveSelfCallForMainFunctionNameOverride,
  );
  it(
    'generates bounded-depth examples and counterexamples for recursive and generic aliases',
    generatesBoundedDepthExamplesForRecursiveAndGenericAliases,
  );
  it('parses @phpstan-type with optional equals sign', () => {
    const entries = parseCheckerInput('/** @phpstan-type Num = int */');
    expect(entries).toHaveLength(1);
    expect(entries[0].ok).toBe(true);
  });
});
