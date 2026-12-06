import { describe, expect, it } from 'vitest';
import { generateChecker } from '../generator/index.ts';
import { formatTypeAstJson } from '../generator/typeAstJson.ts';
import { parseCheckerInput } from '../parser/parseInput.ts';
import { parseCliArgs } from './args.ts';
import { runCli } from './run.ts';

describe('runCli generate', () => {
  it('prints PHP matching generateChecker for the same options', () => {
    const source = 'array{foo: int}';
    const args = parseCliArgs([source]);
    const res = runCli(source, args);
    expect(res.exitCode).toBe(0);
    expect(res.stderr).toBe('');
    expect(res.stdout).toBe(generateChecker(source));
  });

  it('prepends <?php declare(strict_types = 1); when --php-header is passed', () => {
    const source = 'int';
    const args = parseCliArgs(['--php-header', source]);
    const res = runCli(source, args);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.startsWith('<?php declare(strict_types = 1);\n\n')).toBe(
      true,
    );
    expect(res.stdout).toBe(generateChecker(source, { phpHeader: true }));
  });

  it('prints valid PHP on STDOUT, errors on STDERR, and exits 1 on partial failure', () => {
    const source = `/**
 * @phpstan-type Good int
 * @phpstan-type Bad callable(int): void
 * @phpstan-type UsesBad array{cb: Bad}
 */`;
    const args = parseCliArgs([]);
    const res = runCli(source, args);
    expect(res.exitCode).toBe(1);
    expect(res.stdout).toContain('function isGood(mixed $value): bool');
    expect(res.stdout).not.toContain('isBad');
    expect(res.stdout).not.toContain('isUsesBad');
    expect(res.stdout).not.toContain('// Skipped');
    expect(res.stderr).toContain('callable');
    expect(res.stderr).toContain('Bad');
  });
});

describe('runCli --type', () => {
  it('prints the same type AST JSON as formatTypeAstJson', () => {
    const source = 'int|string';
    const args = parseCliArgs(['--type', source]);
    const entries = parseCheckerInput(source);
    const res = runCli(source, args);
    expect(res.exitCode).toBe(0);
    expect(res.stderr).toBe('');
    expect(res.stdout).toBe(formatTypeAstJson(entries));
  });

  it('honors --resolve-aliases for --type output', () => {
    const source = `/**
 * @phpstan-type A int
 * @phpstan-type B A
 */`;
    const withResolve = parseCliArgs(['--type', '--resolve-aliases']);
    const without = parseCliArgs(['--type']);
    expect(runCli(source, withResolve).stdout).not.toBe(
      runCli(source, without).stdout,
    );
  });
});

describe('runCli --trace', () => {
  it('prints an empty trace JSON array when optimize is off', () => {
    const args = parseCliArgs(['--no-optimize', '--trace', 'int']);
    const res = runCli('int', args);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe('[]');
  });

  it('prints a non-empty trace JSON array when optimize is on', () => {
    const args = parseCliArgs(['--trace', 'int']);
    const res = runCli('int', args);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.startsWith('[')).toBe(true);
    expect(res.stdout.length).toBeGreaterThan(2);
  });
});

describe('runCli --examples', () => {
  it('prints an examples harness for --examples', () => {
    const args = parseCliArgs(['--examples', 'int']);
    const res = runCli('int', args);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain(
      "function example(mixed $value): bool { die('example'); }",
    );
    expect(res.stdout).toContain('\\PHPStan\\dumpType(example(0));');
  });

  it('inlines sibling aliases for --examples without --resolve-aliases', () => {
    const source = `/**
 * @phpstan-type PostSummary array{id: positive-int, title: string}
 * @phpstan-type PostListResponse array{posts: list<PostSummary>}
 */`;
    const args = parseCliArgs(['--examples']);
    const res = runCli(source, args);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toContain('function example1(');
    expect(res.stdout).toContain(
      'array{posts: list<array{id: positive-int, title: string}>}',
    );
    expect(res.stdout).toContain("dumpType(example1(['posts' =>");
  });
});
