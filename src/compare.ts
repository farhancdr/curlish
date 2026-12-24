// The Compare view: what changed between two responses.
import { diffLines, foldSame, type DiffLine } from './lib/diff.ts';
import { el, formatSize } from './lib/dom.ts';
import { formatJson, type Header, isJson } from './lib/request.ts';
import type { ApiResponse } from './lib/send.ts';

const MAX_TEXT = 2_000_000;
const MAX_SHOWN = 5000; // lines

/** What kind of content a response holds, and its text if it has any. */
export function readResponse(res: ApiResponse) {
  const charset = /charset="?([^";]+)/i.exec(res.type)?.[1];
  let decoder: TextDecoder;
  try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
  const text = decoder.decode(res.bytes);
  const isImage = /^image\//i.test(res.type);
  const isText = !isImage && !text.slice(0, 2000).includes('\0');
  return { text, isImage, isText, json: isText && /^\s*[[{"]/.test(text) && isJson(text) };
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Whether the status or body differ. Headers such as Date change every time, so they don't count. */
export const isDifferent = (a: ApiResponse, b: ApiResponse) => a.status !== b.status || !sameBytes(a.bytes, b.bytes);

function linesOf({ text, json }: { text: string; json: boolean }): string[] {
  return text ? (json ? formatJson(text) : text).split(/\r?\n/) : [];
}

const SIGNS: Record<DiffLine['kind'], string> = { same: ' ', removed: '-', added: '+' };
const showLine = ({ kind, text }: DiffLine) => el('div', { className: kind }, `${SIGNS[kind]} ${text}`);

function showDiff(lines: DiffLine[]): HTMLElement {
  const box = el('div', { className: 'diff' });
  let room = MAX_SHOWN;
  for (const part of foldSame(lines)) {
    if (part.hidden) {
      const more: HTMLButtonElement = el('button', { type: 'button', className: 'link', onclick: () => more.replaceWith(...part.lines.slice(0, MAX_SHOWN).map(showLine)) },
        `Show ${part.lines.length} unchanged lines`);
      box.append(more);
      continue;
    }
    box.append(...part.lines.slice(0, room).map(showLine));
    room -= part.lines.length;
    if (room < 0) { box.append(el('p', { className: 'message' }, 'There are too many changes to show them all.')); break; }
  }
  return box;
}

function compareHeaders(before: Header[], after: Header[]): DiffLine[] {
  const lines = (headers: Header[]) => headers.map(([name, value]) => `${name.toLowerCase()}: ${value}`).sort();
  return diffLines(lines(before), lines(after)).filter((l) => l.kind !== 'same');
}

function compareBodies(before: ApiResponse, after: ApiResponse): Node {
  const message = (text: string) => el('p', { className: 'message' }, text);
  if (sameBytes(before.bytes, after.bytes)) return message('The body is the same.');
  const [a, b] = [readResponse(before), readResponse(after)];
  if (!(a.isText || !before.bytes.length) || !(b.isText || !after.bytes.length)) {
    return message(`The body is different, but it isn't text: ${formatSize(before.bytes.length)} before, ${formatSize(after.bytes.length)} now.`);
  }
  if (a.text.length + b.text.length > MAX_TEXT) return message('The body is different, but too large to compare line by line.');
  const lines = diffLines(linesOf(a), linesOf(b));
  return lines.some((l) => l.kind !== 'same') ? showDiff(lines) : message('The body differs only in spacing.');
}

export function compareView(before: ApiResponse, after: ApiResponse): Node[] {
  const status = (res: ApiResponse) => `${res.status} ${res.statusText}`.trim();
  const headers = compareHeaders(before.headers, after.headers);
  return [
    ...(before.status !== after.status ? [el('div', { className: 'diff' },
      showLine({ kind: 'removed', text: status(before) }), showLine({ kind: 'added', text: status(after) }))] : []),
    compareBodies(before, after),
    ...(headers.length ? [el('details', { className: 'header-changes' }, el('summary', {}, 'Header changes'),
      el('div', { className: 'diff' }, ...headers.map(showLine)))] : []),
  ];
}
