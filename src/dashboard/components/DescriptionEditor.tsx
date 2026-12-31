import { useEffect, useRef, useState } from 'preact/hooks';
import {
  DescriptionBlock,
  parseDescriptionBlocks,
  parseInlineTokens,
} from '../utils/description';
import { isAndroid } from '@shared/platform';
import styles from './AddTaskDialog.module.css';

type BlockType = 'paragraph' | 'heading' | 'bullet' | 'number' | 'checkbox';

interface ActiveFormats {
  bullet: boolean;
  number: boolean;
  checkbox: boolean;
  heading: boolean;
  bold: boolean;
  italic: boolean;
}

const INITIAL_FORMATS: ActiveFormats = {
  bullet: false,
  number: false,
  checkbox: false,
  heading: false,
  bold: false,
  italic: false,
};

const ZERO_WIDTH = '\u200B';
const CHECKBOX_HIT_X = 20;
const CHECKBOX_HIT_Y = 24;

function normalizeBlockType(raw: string | null | undefined): BlockType {
  if (raw === 'heading' || raw === 'bullet' || raw === 'number' || raw === 'checkbox') {
    return raw;
  }
  return 'paragraph';
}

function appendInlineNodes(parent: HTMLElement, text: string) {
  const tokens = parseInlineTokens(text);
  for (const token of tokens) {
    if (token.type === 'bold') {
      const strong = document.createElement('strong');
      strong.textContent = token.value;
      parent.appendChild(strong);
    } else if (token.type === 'italic') {
      const em = document.createElement('em');
      em.textContent = token.value;
      parent.appendChild(em);
    } else if (token.type === 'link') {
      parent.appendChild(document.createTextNode(token.href + token.trailing));
    } else if (token.value) {
      parent.appendChild(document.createTextNode(token.value));
    }
  }
}

function ensureNonEmptyBreak(block: HTMLElement) {
  const hasVisibleContent = (block.textContent || '').replace(/\u200B/g, '').length > 0;
  const hasBr = Boolean(block.querySelector('br'));
  if (!hasVisibleContent && !hasBr) {
    block.appendChild(document.createElement('br'));
  }
}

function createBlockElement(
  type: BlockType,
  text = '',
  checked = false,
  headingLevel?: number,
): HTMLDivElement {
  const div = document.createElement('div');
  div.setAttribute('data-block-type', type);
  if (type === 'checkbox') {
    div.setAttribute('data-checked', checked ? 'true' : 'false');
  }
  if (type === 'heading' && headingLevel === 1) {
    div.setAttribute('data-heading-level', '1');
  }
  if (text) {
    appendInlineNodes(div, text);
  }
  ensureNonEmptyBreak(div);
  return div;
}

function blockFromParsed(block: DescriptionBlock): HTMLDivElement {
  if (block.type === 'heading') {
    return createBlockElement('heading', block.text, false, block.level);
  }
  if (block.type === 'checkbox') {
    return createBlockElement('checkbox', block.text, block.checked);
  }
  if (block.type === 'bullet') {
    return createBlockElement('bullet', block.text);
  }
  if (block.type === 'number') {
    return createBlockElement('number', block.text);
  }
  if (block.type === 'empty') {
    return createBlockElement('paragraph');
  }
  return createBlockElement('paragraph', block.text);
}

function renderMarkdownIntoEditor(editor: HTMLElement, markdown: string) {
  editor.textContent = '';
  const blocks = markdown ? parseDescriptionBlocks(markdown) : [];
  if (blocks.length === 0) {
    editor.appendChild(createBlockElement('paragraph'));
  } else {
    for (const block of blocks) {
      editor.appendChild(blockFromParsed(block));
    }
  }
  renumberNumberedBlocks(editor);
  updateEmptyState(editor);
}

function renumberNumberedBlocks(editor: HTMLElement) {
  let count = 0;
  for (const child of Array.from(editor.children)) {
    const el = child as HTMLElement;
    if (el.getAttribute('data-block-type') === 'number') {
      count += 1;
      el.setAttribute('data-number', String(count));
    } else {
      count = 0;
      if (el.hasAttribute('data-number')) {
        el.removeAttribute('data-number');
      }
    }
  }
}

function getBlockPlainText(block: HTMLElement): string {
  return (block.textContent || '').replace(/\u200B/g, '');
}

function updateEmptyState(editor: HTMLElement) {
  const children = Array.from(editor.children) as HTMLElement[];
  const isEmpty =
    children.length === 0 ||
    (children.length === 1 &&
      normalizeBlockType(children[0].getAttribute('data-block-type')) === 'paragraph' &&
      getBlockPlainText(children[0]).length === 0);
  if (isEmpty) {
    editor.setAttribute('data-empty', 'true');
  } else {
    editor.removeAttribute('data-empty');
  }
}

function wrapMarkdownMarker(inner: string, marker: '**' | '*'): string {
  if (!inner) return '';
  const leadingMatch = inner.match(/^(\s*)/);
  const trailingMatch = inner.match(/(\s*)$/);
  const leading = leadingMatch ? leadingMatch[1] : '';
  const trailing = trailingMatch ? trailingMatch[1] : '';
  const core = inner.slice(leading.length, inner.length - trailing.length);
  if (!core) return inner;
  return `${leading}${marker}${core}${marker}${trailing}`;
}

function serializeInline(node: Node, activeBold = false, activeItalic = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.nodeValue || '').replace(/\u200B/g, '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return '';

  const isBoldTag =
    tag === 'strong' ||
    tag === 'b' ||
    (el.style?.fontWeight !== '' &&
      (el.style.fontWeight === 'bold' || parseInt(el.style.fontWeight, 10) >= 600));
  const isItalicTag = tag === 'em' || tag === 'i' || el.style?.fontStyle === 'italic';

  const nextBold = activeBold || isBoldTag;
  const nextItalic = activeItalic || isItalicTag;

  let inner = '';
  for (const child of Array.from(el.childNodes)) {
    inner += serializeInline(child, nextBold, nextItalic);
  }

  if (isItalicTag && !activeItalic) {
    inner = wrapMarkdownMarker(inner, '*');
  }
  if (isBoldTag && !activeBold) {
    inner = wrapMarkdownMarker(inner, '**');
  }
  return inner;
}

function serializeBlock(el: HTMLElement, numberCounter: number): string {
  const type = normalizeBlockType(el.getAttribute('data-block-type'));
  let content = '';
  for (const child of Array.from(el.childNodes)) {
    content += serializeInline(child);
  }

  if (type === 'heading') {
    const level = el.getAttribute('data-heading-level') === '1' ? '#' : '##';
    return content.trim() ? `${level} ${content}` : '';
  }
  if (type === 'checkbox') {
    const checked = el.getAttribute('data-checked') === 'true';
    return `${checked ? '- [x]' : '- [ ]'} ${content}`;
  }
  if (type === 'bullet') {
    return `- ${content}`;
  }
  if (type === 'number') {
    return `${numberCounter}. ${content}`;
  }
  return content;
}

function serializeEditorToMarkdown(editor: HTMLElement): string {
  const lines: string[] = [];
  let numberCounter = 0;

  for (const child of Array.from(editor.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.nodeValue || '').replace(/\u200B/g, '');
      if (text) {
        numberCounter = 0;
        lines.push(text);
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;

    const el = child as HTMLElement;
    const type = normalizeBlockType(el.getAttribute('data-block-type'));
    if (type === 'number') {
      numberCounter += 1;
    } else {
      numberCounter = 0;
    }
    lines.push(serializeBlock(el, numberCounter));
  }

  return lines.join('\n');
}

function ensureDirectBlockChildren(editor: HTMLElement) {
  const nodes = Array.from(editor.childNodes);
  if (nodes.length === 0) {
    editor.appendChild(createBlockElement('paragraph'));
    return;
  }

  let didWrap = false;
  for (const node of nodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const div = document.createElement('div');
      div.setAttribute('data-block-type', 'paragraph');
      editor.insertBefore(div, node);
      div.appendChild(node);
      didWrap = true;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag !== 'div' || !el.hasAttribute('data-block-type')) {
        if (tag === 'div' || tag === 'p') {
          el.setAttribute('data-block-type', 'paragraph');
        } else {
          const div = document.createElement('div');
          div.setAttribute('data-block-type', 'paragraph');
          editor.insertBefore(div, el);
          div.appendChild(el);
          didWrap = true;
        }
      }
    }
  }

  if (didWrap) {
    renumberNumberedBlocks(editor);
  }

  const sel = window.getSelection();
  if (sel && document.activeElement === editor) {
    if (sel.rangeCount === 0 || sel.anchorNode === editor || !editor.contains(sel.anchorNode)) {
      const firstBlock = editor.firstElementChild as HTMLElement | null;
      if (firstBlock) placeCaretAtStart(firstBlock);
    }
  }
}

function findBlockForNode(editor: HTMLElement, node: Node | null): HTMLElement | null {
  let curr: Node | null = node;
  while (curr && curr !== editor) {
    if (curr.parentNode === editor && curr.nodeType === Node.ELEMENT_NODE) {
      return curr as HTMLElement;
    }
    curr = curr.parentNode;
  }
  return null;
}

function placeCaretAtStart(el: HTMLElement) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  const firstChild = el.firstChild;
  if (firstChild && firstChild.nodeType === Node.TEXT_NODE) {
    range.setStart(firstChild, 0);
  } else {
    range.setStart(el, 0);
  }
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function placeCaretAfterNode(node: Node) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  if (node.nodeType === Node.TEXT_NODE) {
    range.setStart(node, node.nodeValue?.length || 0);
  } else {
    range.setStartAfter(node);
  }
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function getCaretOffsetInBlock(block: HTMLElement, range: Range): number {
  const preRange = range.cloneRange();
  preRange.selectNodeContents(block);
  preRange.setEnd(range.startContainer, range.startOffset);
  return preRange.toString().replace(/\u200B/g, '').length;
}

function getSelectedBlocks(editor: HTMLElement): HTMLElement[] {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return [];
  const range = sel.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return [];

  const startBlock = findBlockForNode(editor, range.startContainer);
  const endBlock = findBlockForNode(editor, range.endContainer);
  if (!startBlock) return [];
  if (!endBlock || startBlock === endBlock) return [startBlock];

  const blocks: HTMLElement[] = [];
  let started = false;
  for (const child of Array.from(editor.children)) {
    const el = child as HTMLElement;
    if (el === startBlock) started = true;
    if (started) {
      if (el === endBlock) {
        const endCheck = document.createRange();
        endCheck.selectNodeContents(endBlock);
        endCheck.setEnd(range.endContainer, range.endOffset);
        if (endCheck.toString().replace(/\u200B/g, '').length > 0) {
          blocks.push(el);
        }
        break;
      }
      blocks.push(el);
    }
  }
  return blocks;
}

function setBlockType(el: HTMLElement, type: BlockType, checked = false) {
  el.setAttribute('data-block-type', type);
  if (type === 'checkbox') {
    if (!el.hasAttribute('data-checked')) {
      el.setAttribute('data-checked', checked ? 'true' : 'false');
    }
  } else {
    el.removeAttribute('data-checked');
  }
  if (type !== 'heading') {
    el.removeAttribute('data-heading-level');
  }
  if (type !== 'number') {
    el.removeAttribute('data-number');
  }
  ensureNonEmptyBreak(el);
}

function removeLeadingCharsFromBlock(block: HTMLElement, count: number) {
  let remaining = count;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const toRemove: Node[] = [];
  let node: Node | null;
  while (remaining > 0 && (node = walker.nextNode())) {
    const text = node.nodeValue || '';
    let consumed = 0;
    let newText = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === ZERO_WIDTH) continue;
      if (remaining > 0) {
        remaining -= 1;
        consumed += 1;
      } else {
        newText += ch;
      }
    }
    if (consumed > 0) {
      if (newText.length === 0) {
        toRemove.push(node);
      } else {
        node.nodeValue = newText;
      }
    }
  }
  for (const n of toRemove) {
    n.parentNode?.removeChild(n);
  }
  ensureNonEmptyBreak(block);
}

function tryApplyInlineShortcut(editor: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  if (range.startContainer.nodeType !== Node.TEXT_NODE) return false;

  const textNode = range.startContainer as Text;
  if (!editor.contains(textNode)) return false;

  const before = textNode.nodeValue?.slice(0, range.startOffset) || '';
  const after = textNode.nodeValue?.slice(range.startOffset) || '';

  // Bold shortcut: **text**
  const boldMatch = before.match(/(.*?)(\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*)$/);
  if (boldMatch) {
    const prefix = boldMatch[1];
    const inner = boldMatch[3];
    const parent = textNode.parentNode;
    if (!parent) return false;
    const tag = (parent as HTMLElement).tagName?.toLowerCase();
    if (tag === 'strong' || tag === 'b') return false;

    const strong = document.createElement('strong');
    strong.textContent = inner;
    const afterText = document.createTextNode(ZERO_WIDTH + after);

    if (prefix) {
      textNode.nodeValue = prefix;
      parent.insertBefore(strong, textNode.nextSibling);
      parent.insertBefore(afterText, strong.nextSibling);
    } else {
      parent.insertBefore(strong, textNode);
      parent.insertBefore(afterText, strong.nextSibling);
      parent.removeChild(textNode);
    }

    const nextRange = document.createRange();
    nextRange.setStart(afterText, 1);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  // Italic shortcut: *text* (avoid matching inside **)
  const italicMatch = before.match(/(.*?)(?<!\*)(\*(?=\S)([^*\n]+?)(?<=\S)\*)$/);
  if (italicMatch) {
    const prefix = italicMatch[1];
    const inner = italicMatch[3];
    const parent = textNode.parentNode;
    if (!parent) return false;
    const tag = (parent as HTMLElement).tagName?.toLowerCase();
    if (tag === 'em' || tag === 'i') return false;

    const em = document.createElement('em');
    em.textContent = inner;
    const afterText = document.createTextNode(ZERO_WIDTH + after);

    if (prefix) {
      textNode.nodeValue = prefix;
      parent.insertBefore(em, textNode.nextSibling);
      parent.insertBefore(afterText, em.nextSibling);
    } else {
      parent.insertBefore(em, textNode);
      parent.insertBefore(afterText, em.nextSibling);
      parent.removeChild(textNode);
    }

    const nextRange = document.createRange();
    nextRange.setStart(afterText, 1);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  return false;
}

function tryApplyBlockShortcut(editor: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  const block = findBlockForNode(editor, range.startContainer);
  if (!block) return false;
  if (normalizeBlockType(block.getAttribute('data-block-type')) !== 'paragraph') {
    return false;
  }

  const caretOffset = getCaretOffsetInBlock(block, range);
  const text = getBlockPlainText(block);
  const before = text.slice(0, caretOffset);

  const checkboxMatch = before.match(/^(?:[-*]\s+)?\[([ xX]?)\]\s$/);
  if (checkboxMatch) {
    const isChecked = checkboxMatch[1].toLowerCase() === 'x';
    removeLeadingCharsFromBlock(block, checkboxMatch[0].length);
    setBlockType(block, 'checkbox', isChecked);
    block.setAttribute('data-checked', isChecked ? 'true' : 'false');
    placeCaretAtStart(block);
    return true;
  }

  const bulletMatch = before.match(/^[-*•]\s$/);
  if (bulletMatch) {
    removeLeadingCharsFromBlock(block, bulletMatch[0].length);
    setBlockType(block, 'bullet');
    placeCaretAtStart(block);
    return true;
  }

  const numberMatch = before.match(/^\d+\.\s$/);
  if (numberMatch) {
    removeLeadingCharsFromBlock(block, numberMatch[0].length);
    setBlockType(block, 'number');
    placeCaretAtStart(block);
    return true;
  }

  const headingMatch = before.match(/^(#{1,3})\s$/);
  if (headingMatch) {
    removeLeadingCharsFromBlock(block, headingMatch[0].length);
    setBlockType(block, 'heading');
    if (headingMatch[1].length === 1) {
      block.setAttribute('data-heading-level', '1');
    }
    placeCaretAtStart(block);
    return true;
  }

  return false;
}

function isCaretInCheckboxGutter(block: HTMLElement, clientX: number, clientY: number): boolean {
  const rect = block.getBoundingClientRect();
  const hitX = isAndroid() ? 32 : CHECKBOX_HIT_X;
  const hitY = isAndroid() ? 32 : CHECKBOX_HIT_Y;
  return clientX - rect.left <= hitX && clientY - rect.top <= hitY;
}

interface DescriptionEditorProps {
  value: string;
  onChange: (nextMarkdown: string) => void;
  placeholder?: string;
}

export const DescriptionEditor = ({
  value,
  onChange,
  placeholder = 'Add sub-topics, questions, or lecture notes...',
}: DescriptionEditorProps) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const hoverBlockRef = useRef<HTMLElement | null>(null);
  const [formats, setFormats] = useState<ActiveFormats>(INITIAL_FORMATS);

  const syncFormats = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) {
      setFormats(INITIAL_FORMATS);
      return;
    }

    const blocks = getSelectedBlocks(editor);
    const hasType = (t: BlockType) =>
      blocks.length > 0 && blocks.every((b) => normalizeBlockType(b.getAttribute('data-block-type')) === t);

    let bold = false;
    let italic = false;
    try {
      bold = document.queryCommandState('bold');
      italic = document.queryCommandState('italic');
    } catch {
      bold = false;
      italic = false;
    }

    setFormats({
      bullet: hasType('bullet'),
      number: hasType('number'),
      checkbox: hasType('checkbox'),
      heading: hasType('heading'),
      bold,
      italic,
    });
  };

  const emitChange = () => {
    const editor = editorRef.current;
    if (!editor) return;
    renumberNumberedBlocks(editor);
    updateEmptyState(editor);
    const md = serializeEditorToMarkdown(editor);
    lastEmittedRef.current = md;
    onChange(md);
    syncFormats();
  };

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (lastEmittedRef.current === value) return;
    renderMarkdownIntoEditor(editor, value);
    lastEmittedRef.current = value;
  }, [value]);

  useEffect(() => {
    const onSelectionChange = () => {
      const editor = editorRef.current;
      if (!editor) return;
      if (document.activeElement === editor || editor.contains(document.activeElement)) {
        syncFormats();
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  const clearHoverCheckbox = () => {
    if (hoverBlockRef.current) {
      hoverBlockRef.current.removeAttribute('data-checkbox-hover');
      hoverBlockRef.current = null;
    }
  };

  const handleBlockToggle = (targetType: Exclude<BlockType, 'paragraph'>) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    ensureDirectBlockChildren(editor);

    let blocks = getSelectedBlocks(editor);
    if (blocks.length === 0) {
      const first = editor.firstElementChild as HTMLElement | null;
      if (!first) return;
      placeCaretAtStart(first);
      blocks = [first];
    }

    const shouldTurnOff = blocks.every(
      (b) => normalizeBlockType(b.getAttribute('data-block-type')) === targetType,
    );

    for (const block of blocks) {
      setBlockType(block, shouldTurnOff ? 'paragraph' : targetType);
    }

    emitChange();
  };

  const handleInlineToggle = (cmd: 'bold' | 'italic') => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    ensureDirectBlockChildren(editor);
    try {
      document.execCommand(cmd, false);
    } catch {
      return;
    }
    emitChange();
  };

  const handleInput = () => {
    const editor = editorRef.current;
    if (!editor) return;
    ensureDirectBlockChildren(editor);
    tryApplyBlockShortcut(editor);
    tryApplyInlineShortcut(editor);
    emitChange();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const editor = editorRef.current;
    if (!editor) return;

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        handleInlineToggle('bold');
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        handleInlineToggle('italic');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      ensureDirectBlockChildren(editor);

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const block = findBlockForNode(editor, range.startContainer);
      if (!block) return;

      const type = normalizeBlockType(block.getAttribute('data-block-type'));
      const blockText = getBlockPlainText(block);

      // Pressing Enter on an empty list item exits the list back to a paragraph
      if (
        sel.isCollapsed &&
        (type === 'bullet' || type === 'number' || type === 'checkbox') &&
        blockText.trim().length === 0
      ) {
        setBlockType(block, 'paragraph');
        placeCaretAtStart(block);
        emitChange();
        return;
      }

      if (!range.collapsed) {
        range.deleteContents();
      }

      const afterRange = document.createRange();
      afterRange.selectNodeContents(block);
      afterRange.setStart(range.startContainer, range.startOffset);
      const fragment = afterRange.extractContents();

      const nextType: BlockType = type === 'heading' ? 'paragraph' : type;
      const newBlock = createBlockElement(nextType, '', false);
      newBlock.textContent = '';
      newBlock.appendChild(fragment);
      // Clean leftover trailing placeholder breaks if text exists
      if (getBlockPlainText(newBlock).length > 0) {
        for (const br of Array.from(newBlock.querySelectorAll('br'))) {
          br.remove();
        }
      }
      ensureNonEmptyBreak(block);
      ensureNonEmptyBreak(newBlock);

      editor.insertBefore(newBlock, block.nextSibling);
      placeCaretAtStart(newBlock);
      emitChange();
      return;
    }

    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const block = findBlockForNode(editor, range.startContainer);
      if (!block) return;

      const offset = getCaretOffsetInBlock(block, range);
      if (offset !== 0) return;

      const type = normalizeBlockType(block.getAttribute('data-block-type'));
      if (type !== 'paragraph') {
        e.preventDefault();
        setBlockType(block, 'paragraph');
        placeCaretAtStart(block);
        emitChange();
        return;
      }

      const prevBlock = block.previousElementSibling as HTMLElement | null;
      if (prevBlock) {
        e.preventDefault();
        // Keep bookmark at join point
        const marker = document.createTextNode(ZERO_WIDTH);
        if (getBlockPlainText(prevBlock).length === 0) {
          prevBlock.textContent = '';
        }
        prevBlock.appendChild(marker);

        while (block.firstChild) {
          const child = block.firstChild;
          if (
            child.nodeType === Node.ELEMENT_NODE &&
            (child as HTMLElement).tagName.toLowerCase() === 'br'
          ) {
            block.removeChild(child);
            continue;
          }
          prevBlock.appendChild(child);
        }
        block.remove();
        ensureNonEmptyBreak(prevBlock);
        placeCaretAfterNode(marker);
        emitChange();
      }
    }
  };

  const handleMouseMove = (e: MouseEvent) => {
    const editor = editorRef.current;
    if (!editor) return;
    const block = findBlockForNode(editor, e.target as Node);
    if (
      block &&
      normalizeBlockType(block.getAttribute('data-block-type')) === 'checkbox' &&
      isCaretInCheckboxGutter(block, e.clientX, e.clientY)
    ) {
      if (hoverBlockRef.current && hoverBlockRef.current !== block) {
        hoverBlockRef.current.removeAttribute('data-checkbox-hover');
      }
      block.setAttribute('data-checkbox-hover', 'true');
      hoverBlockRef.current = block;
      editor.setAttribute('data-checkbox-pointer', 'true');
    } else {
      clearHoverCheckbox();
      editor.removeAttribute('data-checkbox-pointer');
    }
  };

  const handleMouseDown = (e: MouseEvent) => {
    const editor = editorRef.current;
    if (!editor) return;
    const block = findBlockForNode(editor, e.target as Node);
    if (
      block &&
      normalizeBlockType(block.getAttribute('data-block-type')) === 'checkbox' &&
      isCaretInCheckboxGutter(block, e.clientX, e.clientY)
    ) {
      e.preventDefault();
      const nextChecked = block.getAttribute('data-checked') !== 'true';
      block.setAttribute('data-checked', nextChecked ? 'true' : 'false');
      emitChange();
    }
  };

  const handlePaste = (e: ClipboardEvent) => {
    const editor = editorRef.current;
    if (!editor) return;
    const text = e.clipboardData?.getData('text/plain');
    if (text === undefined) return;
    e.preventDefault();

    ensureDirectBlockChildren(editor);
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) {
      range.deleteContents();
    }

    const normalized = text.replace(/\r\n/g, '\n');
    const hasMultilineOrMarkdown =
      normalized.includes('\n') ||
      /(?:^[-*•]\s|^\d+\.\s|^#{1,3}\s|\*\*[^*]+\*\*|\*[^*]+\*)/.test(normalized);

    if (!hasMultilineOrMarkdown) {
      const node = document.createTextNode(normalized);
      range.insertNode(node);
      placeCaretAfterNode(node);
      emitChange();
      return;
    }

    const parsed = parseDescriptionBlocks(normalized);
    const currentBlock = findBlockForNode(editor, range.startContainer);
    if (!currentBlock) return;

    const currentEmpty = getBlockPlainText(currentBlock).length === 0;
    if (parsed.length === 1 && !currentEmpty && parsed[0].type === 'paragraph') {
      const temp = document.createElement('span');
      appendInlineNodes(temp, parsed[0].text);
      let lastNode: Node | null = null;
      while (temp.firstChild) {
        const child = temp.firstChild;
        range.insertNode(child);
        range.setStartAfter(child);
        range.collapse(true);
        lastNode = child;
      }
      if (lastNode) placeCaretAfterNode(lastNode);
      emitChange();
      return;
    }

    // Split the current block at the cursor so pasted lines land in the right spot
    const tailRange = document.createRange();
    tailRange.selectNodeContents(currentBlock);
    tailRange.setStart(range.startContainer, range.startOffset);
    const trailingFragment = currentEmpty ? null : tailRange.extractContents();
    const hasTrailing =
      trailingFragment !== null &&
      (trailingFragment.textContent || '').replace(/\u200B/g, '').length > 0;

    let insertAfter: HTMLElement = currentBlock;
    let lastInserted: HTMLElement | null = null;
    const currentHasLeading = getBlockPlainText(currentBlock).length > 0;

    parsed.forEach((p, idx) => {
      if (idx === 0 && currentHasLeading && p.type === 'paragraph') {
        if (p.text) {
          for (const br of Array.from(currentBlock.querySelectorAll('br'))) {
            br.remove();
          }
          appendInlineNodes(currentBlock, p.text);
        }
        ensureNonEmptyBreak(currentBlock);
        lastInserted = currentBlock;
        insertAfter = currentBlock;
        return;
      }

      const newBlock = blockFromParsed(p);
      if (idx === 0 && currentEmpty) {
        editor.replaceChild(newBlock, currentBlock);
      } else {
        editor.insertBefore(newBlock, insertAfter.nextSibling);
      }
      insertAfter = newBlock;
      lastInserted = newBlock;
    });

    if (lastInserted) {
      const targetBlock = lastInserted as HTMLElement;
      const marker = hasTrailing ? document.createTextNode(ZERO_WIDTH) : null;
      if (marker && trailingFragment) {
        if (getBlockPlainText(targetBlock).length === 0) {
          targetBlock.textContent = '';
        }
        targetBlock.appendChild(marker);
        while (trailingFragment.firstChild) {
          const child = trailingFragment.firstChild;
          if (
            child.nodeType === Node.ELEMENT_NODE &&
            (child as HTMLElement).tagName.toLowerCase() === 'br'
          ) {
            trailingFragment.removeChild(child);
            continue;
          }
          targetBlock.appendChild(child);
        }
        ensureNonEmptyBreak(targetBlock);
        placeCaretAfterNode(marker);
      } else {
        const endRange = document.createRange();
        endRange.selectNodeContents(targetBlock);
        endRange.collapse(false);
        sel.removeAllRanges();
        sel.addRange(endRange);
      }
    }
    emitChange();
  };

  return (
    <div class={styles.editorBox}>
      <div class={styles.editorToolbar}>
        <div class={styles.toolbarButtons}>
          <button
            type="button"
            class={`${styles.toolbarBtn} ${formats.bullet ? styles.toolbarBtnActive : ''}`}
            title="Bullet list"
            aria-label="Bullet list"
            aria-pressed={formats.bullet}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleBlockToggle('bullet')}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              width="14"
              height="14"
              aria-hidden="true"
            >
              <line x1="9" y1="6" x2="20" y2="6" />
              <line x1="9" y1="12" x2="20" y2="12" />
              <line x1="9" y1="18" x2="20" y2="18" />
              <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
            </svg>
          </button>
          <button
            type="button"
            class={`${styles.toolbarBtn} ${formats.number ? styles.toolbarBtnActive : ''}`}
            title="Numbered list"
            aria-label="Numbered list"
            aria-pressed={formats.number}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleBlockToggle('number')}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              width="14"
              height="14"
              aria-hidden="true"
            >
              <line x1="10" y1="6" x2="21" y2="6" />
              <line x1="10" y1="12" x2="21" y2="12" />
              <line x1="10" y1="18" x2="21" y2="18" />
              <text
                x="4.5"
                y="7.8"
                fontSize="6.5"
                fontWeight="700"
                textAnchor="middle"
                fill="currentColor"
                stroke="none"
              >
                1
              </text>
              <text
                x="4.5"
                y="13.8"
                fontSize="6.5"
                fontWeight="700"
                textAnchor="middle"
                fill="currentColor"
                stroke="none"
              >
                2
              </text>
              <text
                x="4.5"
                y="19.8"
                fontSize="6.5"
                fontWeight="700"
                textAnchor="middle"
                fill="currentColor"
                stroke="none"
              >
                3
              </text>
            </svg>
          </button>
          <button
            type="button"
            class={`${styles.toolbarBtn} ${formats.checkbox ? styles.toolbarBtnActive : ''}`}
            title="Checklist"
            aria-label="Checklist"
            aria-pressed={formats.checkbox}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleBlockToggle('checkbox')}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              width="14"
              height="14"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <polyline points="8 12 11 15 16.5 9" />
            </svg>
          </button>
          <span class={styles.toolbarDivider} aria-hidden="true" />
          <button
            type="button"
            class={`${styles.toolbarBtn} ${formats.bold ? styles.toolbarBtnActive : ''}`}
            title="Bold (Ctrl+B)"
            aria-label="Bold"
            aria-pressed={formats.bold}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInlineToggle('bold')}
          >
            <span class={styles.toolbarGlyphBold}>B</span>
          </button>
          <button
            type="button"
            class={`${styles.toolbarBtn} ${formats.italic ? styles.toolbarBtnActive : ''}`}
            title="Italic (Ctrl+I)"
            aria-label="Italic"
            aria-pressed={formats.italic}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleInlineToggle('italic')}
          >
            <span class={styles.toolbarGlyphItalic}>I</span>
          </button>
          <button
            type="button"
            class={`${styles.toolbarBtn} ${formats.heading ? styles.toolbarBtnActive : ''}`}
            title="Heading"
            aria-label="Heading"
            aria-pressed={formats.heading}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleBlockToggle('heading')}
          >
            <span class={styles.toolbarGlyphHeading}>H</span>
          </button>
        </div>
      </div>

      <div
        ref={editorRef}
        class={styles.liveEditor}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label="Description"
        data-placeholder={placeholder}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          clearHoverCheckbox();
          editorRef.current?.removeAttribute('data-checkbox-pointer');
        }}
        onMouseDown={handleMouseDown}
        onPaste={handlePaste}
        onBlur={() => {
          clearHoverCheckbox();
          setFormats(INITIAL_FORMATS);
        }}
      />
    </div>
  );
};
