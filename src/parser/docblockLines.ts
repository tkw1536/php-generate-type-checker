export type DocLine = {
  readonly content: string;
  /** Absolute start of the raw source line. */
  readonly start: number;
  readonly end: number;
  /** Absolute start of {@link content} within the original source. */
  readonly contentStart: number;
};

/** Split a block comment into lines with absolute character offsets. */
export function splitDocblockLines(source: string, baseOffset = 0): DocLine[] {
  const lines: DocLine[] = [];
  let offset = 0;
  const rawLines = source.split('\n');

  for (let lineIndex = 0; lineIndex < rawLines.length; lineIndex++) {
    const raw = rawLines[lineIndex];
    const lineStart = baseOffset + offset;
    let contentStart = lineStart;
    let content = raw;

    if (lineIndex === 0) {
      const prefix = raw.match(/^\/\*+\s?/u)?.[0] ?? '';
      contentStart = lineStart + prefix.length;
      content = raw.slice(prefix.length);
    }
    if (lineIndex === rawLines.length - 1) {
      content = content.replace(/\*+\/\s*$/u, '');
    }

    lines.push({
      content,
      start: lineStart,
      end: lineStart + raw.length,
      contentStart,
    });
    offset += raw.length + 1;
  }

  return lines;
}

export function stripDocLinePrefix(line: string): string {
  return line.replace(/^\s*\*+\s?/u, '');
}

export function normalizeTypeString(typeString: string): string {
  return typeString.replaceAll(/\s+/gu, ' ').trim();
}
