import { fingerprint, toPlain } from './history.ts';
import type { ApiRequest } from './request.ts';

const KEY = 'saved';

export interface SavedEntry {
  id: string;
  name: string;
  /** '' when it isn't in a folder. */
  folder: string;
  request: ApiRequest;
}

export async function loadSaved(): Promise<SavedEntry[]> {
  const stored = await chrome.storage.local.get<{ [KEY]?: SavedEntry[] }>(KEY);
  return stored[KEY] ?? [];
}

interface SaveInput {
  /** Leave out to create a new entry. */
  id?: string;
  name: string;
  folder: string;
  req: ApiRequest;
}

export async function putSaved({ id, name, folder, req }: SaveInput): Promise<SavedEntry> {
  const entries = await loadSaved();
  const entry: SavedEntry = { id: id ?? crypto.randomUUID(), name, folder, request: toPlain(req) };
  const at = entries.findIndex((e) => e.id === entry.id);
  if (at < 0) entries.push(entry);
  else entries[at] = entry;
  await chrome.storage.local.set({ [KEY]: entries });
  return entry;
}

export async function addSaved(added: Omit<SavedEntry, 'id'>[]): Promise<void> {
  const entries = added.map((entry) => ({ ...entry, id: crypto.randomUUID() }));
  await chrome.storage.local.set({ [KEY]: [...await loadSaved(), ...entries] });
}

export async function deleteSaved(id: string): Promise<void> {
  await chrome.storage.local.set({ [KEY]: (await loadSaved()).filter((e) => e.id !== id) });
}

export const isChanged = (entry: SavedEntry, req: ApiRequest) => fingerprint(entry.request) !== fingerprint(req);

// [[folder, entries], ...] in alphabetical order, with loose requests first.
export function groupByFolder(entries: SavedEntry[]): [folder: string, entries: SavedEntry[]][] {
  const groups = new Map<string, SavedEntry[]>();
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    const group = groups.get(entry.folder);
    if (group) group.push(entry);
    else groups.set(entry.folder, [entry]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
