// The response DevTools recorded, brought along to the editor so a repeated request can be compared with it.
import type { Entry } from 'har-format';
import type { Header } from './request.ts';
import type { ApiResponse } from './send.ts';

/** Goes through chrome.storage, so it holds only plain values. */
export interface RecordedResponse {
  status: number;
  statusText: string;
  headers: Header[];
  type: string;
  content: string;
  encoding: string;
  ms: number;
}

const MAX_CONTENT = 2_000_000; // session storage holds 10 MB

function readContent(entry: Entry): Promise<[content: string | null, encoding: string]> {
  // Entries recorded before Curlish was ready may not have getContent.
  if (!('getContent' in entry)) return Promise.resolve([entry.response.content.text ?? null, entry.response.content.encoding ?? '']);
  return new Promise((resolve) => {
    (entry as chrome.devtools.network.Request).getContent((content, encoding) => resolve([content, encoding]));
  });
}

// Written the way fetch() reports them, or the comparison would show differences that aren't there.
export function readHeaders(headers: { name: string; value: string }[]): Header[] {
  const map = new Map<string, string>();
  for (const { name, value } of headers) {
    const key = name.toLowerCase();
    if (key.startsWith(':') || key === 'set-cookie') continue;
    const text = value.replace(/\n/g, ', ');
    map.set(key, map.has(key) ? `${map.get(key)}, ${text}` : text);
  }
  return [...map].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** Undefined when there was no response, or Chrome no longer has its body, or it is very large. */
export async function recordResponse(entry: Entry): Promise<RecordedResponse | undefined> {
  const { response, time } = entry;
  if (!response?.status) return undefined;
  const [content, encoding] = await readContent(entry);
  if (content === null && response.content.size > 0) return undefined;
  if (content && content.length > MAX_CONTENT) return undefined;
  const headers = readHeaders(response.headers);
  return {
    status: response.status, statusText: response.statusText, headers, content: content ?? '', encoding: encoding ?? '',
    type: headers.find(([name]) => name === 'content-type')?.[1] ?? response.content.mimeType ?? '',
    ms: Math.round(time),
  };
}

export function toResponse({ status, statusText, headers, type, content, encoding, ms }: RecordedResponse): ApiResponse {
  const base64 = encoding === 'base64';
  return {
    status, statusText, headers, ms, redirectedTo: '', skipped: [],
    // DevTools has already decoded text, so its original charset no longer applies.
    type: base64 ? type : `${type.split(';')[0]};charset=utf-8`,
    bytes: base64 ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : new TextEncoder().encode(content),
  };
}
