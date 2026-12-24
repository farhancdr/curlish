const KEY = 'history';
const MAX_ENTRIES = 50;
const MAX_TOTAL = 4_000_000; // chrome.storage.local holds 10 MB

export const loadHistory = async () => (await chrome.storage.local.get(KEY))[KEY] ?? [];
export const clearHistory = () => chrome.storage.local.remove(KEY);

// Chosen files can't be stored, only their names.
export const toPlain = (req) => JSON.parse(JSON.stringify(req, (key, value) => (key === 'file' ? undefined : value)));

export async function addHistory(req, status) {
  const request = toPlain(req);
  const same = JSON.stringify(request);
  const entries = (await loadHistory()).filter((e) => JSON.stringify(e.request) !== same);
  let total = 0;
  const kept = [{ time: Date.now(), status, request }, ...entries]
    .slice(0, MAX_ENTRIES)
    .filter((e) => (total += JSON.stringify(e).length) < MAX_TOTAL);
  await chrome.storage.local.set({ [KEY]: kept });
}
