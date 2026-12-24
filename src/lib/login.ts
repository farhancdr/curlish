// "Refresh login": replaces expired cookies and tokens in a request with current ones from the browser.
// Nothing is collected in advance. Cookies are read, and DevTools is asked for tokens, only on request.
import type { Entry } from 'har-format';
import { sendMessage, type Message } from './messages.ts';
import { type ApiRequest, buildUrl, dropHeader, parseAuth, withScheme } from './request.ts';

const LOGIN_HEADER = /^authorization$|token|csrf|xsrf|api-?key|session/i;
const REPLY_WAIT = 400; // DevTools windows answer within a few ms; silence means there are none

/** By lower-case header name. */
export type LoginHeaders = Record<string, { value: string; time: number }>;

type Cookie = Pick<chrome.cookies.Cookie, 'name' | 'value'>;

// ---- pure parts ----

/** The newest value of each login header sent to this origin. */
export function latestLoginHeaders(entries: Entry[], origin: string): LoginHeaders {
  const found: LoginHeaders = {};
  for (const { request, response, startedDateTime } of entries) {
    // A rejected request may be the one carrying the expired token.
    if (response?.status === 401 || new URL(request.url).origin !== origin) continue;
    const time = new Date(startedDateTime).getTime();
    for (const { name, value } of request.headers) {
      const key = name.toLowerCase();
      if (value && LOGIN_HEADER.test(key) && !(found[key]?.time > time)) found[key] = { value, time };
    }
  }
  return found;
}

/** Changes req in place. Returns what was found and how much of it was different. */
export function applyLogin(req: ApiRequest, cookies: Cookie[], headers: LoginHeaders) {
  const result = { found: 0, cookies: 0, headers: [] as string[] };

  const seen = new Set<string>();
  for (const { name, value } of cookies) {
    if (seen.has(name)) continue; // the browser lists the most specific path first
    seen.add(name);
    result.found++;
    const rows = req.cookies.filter((c) => c.key === name);
    if (rows.length && rows.every((c) => c.value === value)) continue;
    result.cookies++;
    if (rows.length) rows.forEach((c) => { c.value = value; });
    else req.cookies.push({ key: name, value, enabled: true });
  }

  for (const [name, { value }] of Object.entries(headers)) {
    const rows = req.headers.filter((h) => h.key.toLowerCase() === name);
    if (name === 'authorization') {
      result.found++;
      const auth = parseAuth(value);
      const same = auth
        ? !rows.length && JSON.stringify(Object.entries(auth).sort()) === JSON.stringify(Object.entries(req.auth).sort())
        : req.auth.type === 'none' && rows.some((h) => h.enabled && h.value === value);
      if (same) continue;
      dropHeader(req, name);
      req.auth = auth ?? { type: 'none', username: '', password: '', token: '' };
      if (!auth) req.headers.push({ key: 'Authorization', value, enabled: true });
      result.headers.push('Authorization');
    } else if (rows.length) { // other headers are only updated, never added
      result.found++;
      if (rows.every((h) => h.value === value)) continue;
      rows.forEach((h) => { h.value = value; });
      result.headers.push(rows[0].key);
    }
  }
  return result;
}

// ---- in DevTools: answer with the headers it has recorded ----

export function answerLoginRequests(entries: Entry[]): void {
  chrome.runtime.onMessage.addListener((message: Message) => {
    if (message.type !== 'find-login') return;
    const headers = latestLoginHeaders(entries, message.origin);
    if (!Object.keys(headers).length) return;
    sendMessage({
      type: 'login-found', id: message.id, tabId: chrome.devtools.inspectedWindow.tabId, headers,
    }).catch(() => {});
  });
}

// ---- in the editor ----

async function askDevTools(origin: string): Promise<LoginHeaders> {
  // DevTools opened on Curlish itself has only seen our own, possibly expired, requests.
  const ownTabs = new Set((await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).map((c) => c.tabId));
  const id = crypto.randomUUID();
  const newest: LoginHeaders = {};
  const collect = (message: Message) => {
    if (message.type !== 'login-found' || message.id !== id || ownTabs.has(message.tabId)) return;
    for (const [name, found] of Object.entries(message.headers)) {
      if (!(newest[name]?.time > found.time)) newest[name] = found;
    }
  };
  chrome.runtime.onMessage.addListener(collect);
  sendMessage({ type: 'find-login', id, origin }).catch(() => {});
  await new Promise((resolve) => { setTimeout(resolve, REPLY_WAIT); });
  chrome.runtime.onMessage.removeListener(collect);
  return newest;
}

/** Must be called straight from a click, since Chrome may ask for permission to read cookies. */
export async function findLogin(req: ApiRequest): Promise<{ cookies: Cookie[]; headers: LoginHeaders }> {
  const url = new URL(withScheme(buildUrl(req).trim()));
  const allowed = await chrome.permissions.request({ permissions: ['cookies'] });
  const [cookies, headers] = await Promise.all([
    allowed ? chrome.cookies.getAll({ url: url.href }) : [],
    askDevTools(url.origin),
  ]);
  return { cookies, headers };
}
