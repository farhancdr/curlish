// Export and import of saved requests as a JSON file. Pure, tested.
import { fingerprint, toPlain } from './history.ts';
import { type ApiRequest, type BodyMode, emptyRequest, RAW_TYPES, type RawType, type Row } from './request.ts';
import type { SavedEntry } from './saved.ts';

export type SharedEntry = Omit<SavedEntry, 'id'>;

const FORMAT = 'curlish-requests';

// ---- leaving out logins ----

const SECRET = /(^|[-_])o?auth([-_]|$)|authori[sz]ation|token|cookie|csrf|xsrf|api[-_]?key|secret|session|passw|pwd|signature|credential|^(key|sig|jwt|sid|pin|otp)$/i;
const JSON_PAIR = /("((?:[^"\\]|\\.)*)"\s*:\s*)(?:"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*)/g;

/** A copy with cookies, tokens and passwords emptied. Names are kept, so Refresh login can fill them in again. */
export function withoutLogin(original: ApiRequest): ApiRequest {
  const req = toPlain(original);
  const empty = (row: Row) => { row.value = ''; delete row.raw; };
  req.cookies.forEach(empty);
  [...req.headers, ...req.params, ...req.body.fields].filter((r) => SECRET.test(r.key)).forEach(empty);
  Object.assign(req.auth, { username: '', password: '', token: '' });
  req.base = req.base.replace(/^([a-z][a-z\d+.-]*:\/\/)?[^/@]*@/i, '$1');
  if (req.body.rawType === 'json') {
    req.body.raw = req.body.raw.replace(JSON_PAIR, (pair, start: string, name: string) => (SECRET.test(name) ? `${start}""` : pair));
  }
  return req;
}

// ---- writing ----

export function toFile(entries: SavedEntry[], includeLogin: boolean): string {
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    requests: entries.map(({ name, folder, request }): SharedEntry => ({
      name, folder, request: { ...(includeLogin ? toPlain(request) : withoutLogin(request)), warnings: [] },
    })),
  }, null, 2);
}

// ---- reading ----

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose => (value && typeof value === 'object' ? value as Loose : {});
const string = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], otherwise: T) => (
  allowed.includes(value as T) ? value as T : otherwise);

function readRow(value: unknown): Row {
  const from = object(value);
  const row: Row = { key: string(from.key), value: string(from.value), enabled: from.enabled !== false };
  if (typeof from.raw === 'string') row.raw = from.raw;
  if (from.type === 'text' || from.type === 'file') row.type = from.type;
  if (typeof from.fileName === 'string') row.fileName = from.fileName;
  return row;
}

// Files come from other people, so only what a request consists of is taken, with the right types.
function readRequest(value: unknown): ApiRequest {
  const from = object(value);
  const auth = object(from.auth);
  const body = object(from.body);
  return {
    ...emptyRequest(),
    method: string(from.method).trim().toUpperCase().slice(0, 20) || 'GET',
    base: string(from.base),
    hash: string(from.hash),
    params: list(from.params).map(readRow),
    headers: list(from.headers).map(readRow),
    cookies: list(from.cookies).map(readRow),
    auth: {
      type: oneOf(auth.type, ['none', 'basic', 'bearer'], 'none'),
      username: string(auth.username), password: string(auth.password), token: string(auth.token),
    },
    body: {
      mode: oneOf<BodyMode>(body.mode, ['none', 'raw', 'urlencoded', 'multipart'], 'none'),
      raw: string(body.raw),
      rawType: oneOf<RawType>(body.rawType, Object.keys(RAW_TYPES) as RawType[], 'text'),
      fields: list(body.fields).map(readRow),
    },
  };
}

export function fromFile(text: string): SharedEntry[] {
  let file: Loose;
  try { file = object(JSON.parse(text)); } catch { throw new Error("This file isn't valid JSON."); }
  if (file.format !== FORMAT) throw new Error("This isn't a file exported from Curlish.");
  if (file.version !== 1) throw new Error('This file was made by a newer version of Curlish. Update Curlish, then try again.');
  return list(file.requests).map((value) => {
    const entry = object(value);
    const request = readRequest(entry.request);
    if (!request.base) throw new Error('A request in this file has no URL, so nothing was imported.');
    return { name: string(entry.name).trim().slice(0, 120) || request.base.slice(0, 120), folder: string(entry.folder).trim().slice(0, 60), request };
  });
}

/** Leaves out requests that are already saved, also when only the login is missing from the file. */
export function onlyNew(incoming: SharedEntry[], saved: SavedEntry[]): SharedEntry[] {
  const key = (entry: SharedEntry, request = entry.request) => JSON.stringify([entry.name, entry.folder, fingerprint(request)]);
  const known = new Set(saved.flatMap((e) => [key(e), key(e, withoutLogin(e.request))]));
  return incoming.filter((entry) => {
    const id = key(entry);
    if (known.has(id)) return false;
    known.add(id);
    return true;
  });
}
