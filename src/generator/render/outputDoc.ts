import {
  formatPhpstanTypeTag,
  type PhpstanTypeAlias,
} from '../../parser/phpstanTypeDocblock.ts';

const CLASS_SUMMARY = 'Provides type checker methods.';

function indefiniteArticle(type: string): 'a' | 'an' {
  const first = type.charAt(0).toLowerCase();
  return first === 'a' || first === 'e' || first === 'i' || first === 'o' || first === 'u'
    ? 'an'
    : 'a';
}

export function formatAliasLines(
  aliases: readonly PhpstanTypeAlias[],
): string[] {
  return aliases.map((alias) => ` * ${formatPhpstanTypeTag(alias)}`);
}

/** Format a function/method PHPDoc with optional local `@phpstan-type` tags. */
export function formatCheckerPhpDocBlock(
  escapedType: string,
  verbose: boolean,
  localAliases: readonly PhpstanTypeAlias[] = [],
): string {
  const aliasLines = formatAliasLines(localAliases);
  if (!verbose) {
    if (aliasLines.length === 0) {
      return `/** @phpstan-assert-if-true ${escapedType} $value */`;
    }
    return `/**\n${aliasLines.join('\n')}\n * @phpstan-assert-if-true ${escapedType} $value\n */`;
  }
  const article = indefiniteArticle(escapedType);
  const aliasSection =
    aliasLines.length === 0 ? '' : `\n *\n${aliasLines.join('\n')}`;
  return `/**
 * Checks if the given value is ${article} ${escapedType}.${aliasSection}
 *
 * @param mixed $value
 *   The value to check.
 *
 * @return bool
 *   TRUE if the given value is ${article} ${escapedType}.
 *
 * @phpstan-assert-if-true ${escapedType} $value
 */`;
}

/**
 * PHPDoc immediately above `class TypeChecker`.
 * Verbose: class summary, optionally with `@phpstan-type` lines in the same block.
 * Non-verbose + aliases: aliases-only block with no blank line before the class.
 */
export function formatClassDocBlock(
  verbose: boolean,
  aliases: readonly PhpstanTypeAlias[],
): string {
  const aliasLines = formatAliasLines(aliases);
  if (verbose) {
    const lines = ['/**', ` * ${CLASS_SUMMARY}`];
    if (aliasLines.length > 0) {
      lines.push(' *', ...aliasLines);
    }
    lines.push(' */');
    return `${lines.join('\n')}\n`;
  }
  if (aliasLines.length === 0) {
    return '';
  }
  return `/**\n${aliasLines.join('\n')}\n */\n`;
}
