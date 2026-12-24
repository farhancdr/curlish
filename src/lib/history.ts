import type { ApiRequest } from './request.ts';

export interface HistoryEntry {
  time: number;
  /** 0 when there was no response. */
  status: number;
  request: ApiRequest;
}

const KEY = 'history';
const MAX_ENTRIES = 50;
const MAX_TOTAL = 4_000_000; // chrome.storage.local holds 10 MB

export async function loadHistory(): Promise<HistoryEntry[]> {
  const stored = await chrome.storage.local.get<{ [KEY]?: HistoryEntry[] }>(KEY);
  return stored[KEY] ?? [];
}

export const clearHistory = () => chrome.storage.local.remove(KEY);

// Chosen files can't be stored, only their names.
export const toPlain = (req: ApiRequest): ApiRequest => (
  JSON.parse(JSON.stringify(req, (key, value) => (key === 'file' ? undefined : value))));

// Chrome's storage reorders object keys, so sort them before comparing. Warnings are not part of the request.
export const fingerprint = (req: ApiRequest) => JSON.stringify({ ...toPlain(req), warnings: [] }, (_key, value: unknown) => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value));

export async function addHistory(req: ApiRequest, status: number): Promise<void> {
  const request = toPlain(req);
  const same = fingerprint(request);
  const entries = (await loadHistory()).filter((e) => fingerprint(e.request) !== same);
  let total = 0;
  const kept = [{ time: Date.now(), status, request }, ...entries]
    .slice(0, MAX_ENTRIES)
    .filter((e) => (total += JSON.stringify(e).length) < MAX_TOTAL);
  await chrome.storage.local.set({ [KEY]: kept });
}
