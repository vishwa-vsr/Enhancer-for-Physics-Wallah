export type FormatAction = 'bullet' | 'number' | 'checkbox' | 'bold' | 'italic' | 'heading';

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'link'; href: string; trailing: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string };

export type DescriptionBlock =
  | { type: 'heading'; level: number; text: string; lineIndex: number }
  | { type: 'checkbox'; checked: boolean; text: string; lineIndex: number }
  | { type: 'bullet'; text: string; lineIndex: number }
  | { type: 'number'; marker: string; text: string; lineIndex: number }
  | { type: 'empty'; lineIndex: number }
  | { type: 'paragraph'; text: string; lineIndex: number };

const CHECKBOX_LINE_RE = /^(\s*)[-*]\s+\[([ xX])\]\s*(.*)$/;
const BULLET_LINE_RE = /^(\s*)[-*•]\s+(.*)$/;
const NUMBER_LINE_RE = /^(\s*)(\d+)\.\s+(.*)$/;
const HEADING_LINE_RE = /^(#{1,3})\s+(.+)$/;
const ANY_LIST_OR_HEADING_PREFIX_RE = /^(\s*)(?:[-*]\s+\[[ xX]\]\s*|[-*•]\s+|\d+\.\s+|#{1,3}\s+)/;

// Match URLs before bold/italic so URLs containing * are never split.
const INLINE_TOKEN_RE =
  /(https?:\/\/[^\s]+|\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*|\*(?=\S)([^*\n]+?)(?<=\S)\*)/g;

export function parseInlineTokens(text: string): InlineToken[] {
  if (!text) return [];
  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }

    const full = match[0];
    if (full.startsWith('http://') || full.startsWith('https://')) {
      const cleanUrl = full.replace(/[.,;!?)]+$/, '');
      tokens.push({
        type: 'link',
        href: cleanUrl,
        trailing: full.slice(cleanUrl.length),
      });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'bold', value: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'italic', value: match[3] });
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

export function parseDescriptionBlocks(text: string): DescriptionBlock[] {
  if (!text) return [];
  const lines = text.split('\n');
  return lines.map((rawLine, lineIndex) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!line.trim()) {
      return { type: 'empty', lineIndex };
    }

    const headingMatch = line.match(HEADING_LINE_RE);
    if (headingMatch) {
      return {
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
        lineIndex,
      };
    }

    const checkboxMatch = line.match(CHECKBOX_LINE_RE);
    if (checkboxMatch) {
      return {
        type: 'checkbox',
        checked: checkboxMatch[2].toLowerCase() === 'x',
        text: checkboxMatch[3],
        lineIndex,
      };
    }

    const bulletMatch = line.match(BULLET_LINE_RE);
    if (bulletMatch) {
      return {
        type: 'bullet',
        text: bulletMatch[2],
        lineIndex,
      };
    }

    const numberMatch = line.match(NUMBER_LINE_RE);
    if (numberMatch) {
      return {
        type: 'number',
        marker: numberMatch[2],
        text: numberMatch[3],
        lineIndex,
      };
    }

    return { type: 'paragraph', text: line, lineIndex };
  });
}

export function getChecklistProgress(text?: string): { done: number; total: number } | null {
  if (!text) return null;
  let done = 0;
  let total = 0;
  for (const block of parseDescriptionBlocks(text)) {
    if (block.type === 'checkbox') {
      total += 1;
      if (block.checked) done += 1;
    }
  }
  return total > 0 ? { done, total } : null;
}

export function toggleCheckboxLine(text: string, lineIndex: number): string {
  const lines = text.split('\n');
  const target = lines[lineIndex];
  if (target === undefined) return text;

  const updated = target.replace(/^(\s*[-*]\s+\[)([ xX])(\])/, (_, prefix, state, suffix) => {
    const nextState = state.toLowerCase() === 'x' ? ' ' : 'x';
    return `${prefix}${nextState}${suffix}`;
  });
  if (updated === target) return text;

  lines[lineIndex] = updated;
  return lines.join('\n');
}

export function handleListEnter(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): { value: string; cursor: number } | null {
  if (selectionStart !== selectionEnd) return null;

  const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
  const lineEndIdx = value.indexOf('\n', selectionStart);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const fullLine = value.slice(lineStart, lineEnd);

  const checkboxMatch = fullLine.match(/^(\s*)([-*]\s+\[[ xX]\]\s+)(.*)$/);
  if (checkboxMatch) {
    const [, indent, marker, content] = checkboxMatch;
    if (selectionStart < lineStart + indent.length + marker.length) return null;
    if (!content.trim() && selectionStart === lineEnd) {
      return {
        value: value.slice(0, lineStart) + value.slice(lineEnd),
        cursor: lineStart,
      };
    }
    const insert = `\n${indent}- [ ] `;
    return {
      value: value.slice(0, selectionStart) + insert + value.slice(selectionEnd),
      cursor: selectionStart + insert.length,
    };
  }

  const bulletMatch = fullLine.match(/^(\s*)([-*•]\s+)(.*)$/);
  if (bulletMatch) {
    const [, indent, marker, content] = bulletMatch;
    if (selectionStart < lineStart + indent.length + marker.length) return null;
    if (!content.trim() && selectionStart === lineEnd) {
      return {
        value: value.slice(0, lineStart) + value.slice(lineEnd),
        cursor: lineStart,
      };
    }
    const insert = `\n${indent}${marker}`;
    return {
      value: value.slice(0, selectionStart) + insert + value.slice(selectionEnd),
      cursor: selectionStart + insert.length,
    };
  }

  const numberMatch = fullLine.match(/^(\s*)(\d+\.\s+)(.*)$/);
  if (numberMatch) {
    const [, indent, marker, content] = numberMatch;
    if (selectionStart < lineStart + indent.length + marker.length) return null;
    if (!content.trim() && selectionStart === lineEnd) {
      return {
        value: value.slice(0, lineStart) + value.slice(lineEnd),
        cursor: lineStart,
      };
    }
    const nextNum = parseInt(marker, 10) + 1;
    const insert = `\n${indent}${nextNum}. `;
    return {
      value: value.slice(0, selectionStart) + insert + value.slice(selectionEnd),
      cursor: selectionStart + insert.length,
    };
  }

  return null;
}

export function applyDescriptionFormat(
  value: string,
  selStart: number,
  selEnd: number,
  action: FormatAction,
): { value: string; selStart: number; selEnd: number } {
  if (action === 'bold' || action === 'italic') {
    const marker = action === 'bold' ? '**' : '*';
    const len = marker.length;
    const selected = value.slice(selStart, selEnd);

    // Unwrap if the outer text already has the matching wrapper
    if (
      selStart >= len &&
      value.slice(selStart - len, selStart) === marker &&
      value.slice(selEnd, selEnd + len) === marker
    ) {
      return {
        value: value.slice(0, selStart - len) + selected + value.slice(selEnd + len),
        selStart: selStart - len,
        selEnd: selEnd - len,
      };
    }

    // Unwrap if the selection itself includes the matching wrapper
    if (
      selected.length >= len * 2 &&
      selected.startsWith(marker) &&
      selected.endsWith(marker)
    ) {
      const inner = selected.slice(len, selected.length - len);
      return {
        value: value.slice(0, selStart) + inner + value.slice(selEnd),
        selStart,
        selEnd: selStart + inner.length,
      };
    }

    const wrapped = `${marker}${selected}${marker}`;
    const nextValue = value.slice(0, selStart) + wrapped + value.slice(selEnd);
    return {
      value: nextValue,
      selStart: selStart + len,
      selEnd: selEnd + len,
    };
  }

  // Block-level line prefix toggle
  const blockStart = value.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const endSearchFrom = selEnd > selStart && value[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const nextNewline = value.indexOf('\n', endSearchFrom);
  const blockEnd = nextNewline === -1 ? value.length : nextNewline;

  const lines = value.slice(blockStart, blockEnd).split('\n');
  const matcher =
    action === 'bullet'
      ? /^(\s*)[-*•]\s+/
      : action === 'checkbox'
        ? /^(\s*)[-*]\s+\[[ xX]\]\s*/
        : action === 'number'
          ? /^(\s*)\d+\.\s+/
          : /^(\s*)#{1,3}\s+/;

  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  const targetLines = nonEmptyLines.length > 0 ? nonEmptyLines : lines;
  const shouldRemove =
    targetLines.length > 0 &&
    targetLines.every((l) => {
      if (action === 'bullet' && CHECKBOX_LINE_RE.test(l)) return false;
      return matcher.test(l);
    });

  let numCounter = 1;
  const nextLines = lines.map((line) => {
    if (shouldRemove) {
      return line.replace(matcher, '$1');
    }
    if (nonEmptyLines.length > 0 && !line.trim()) {
      return line;
    }
    const indentMatch = line.match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1] : '';
    const stripped = line.replace(ANY_LIST_OR_HEADING_PREFIX_RE, '');

    if (action === 'bullet') return `${indent}- ${stripped}`;
    if (action === 'checkbox') return `${indent}- [ ] ${stripped}`;
    if (action === 'number') return `${indent}${numCounter++}. ${stripped}`;
    return `## ${stripped}`;
  });

  const replacement = nextLines.join('\n');
  const nextValue = value.slice(0, blockStart) + replacement + value.slice(blockEnd);
  const delta = replacement.length - (blockEnd - blockStart);

  if (selStart === selEnd) {
    const nextPos = Math.max(blockStart, selEnd + delta);
    return { value: nextValue, selStart: nextPos, selEnd: nextPos };
  }
  return {
    value: nextValue,
    selStart: blockStart,
    selEnd: blockStart + replacement.length,
  };
}
