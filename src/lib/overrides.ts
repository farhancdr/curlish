// Response overrides: rules that answer a page's request with an edited response.
import type { Entry } from 'har-format';
import { type Header, toBase64 } from './request.ts';

export interface OverrideRule {
  id: string;
  enabled: boolean;
  /** '*' matches every method. */
  method: string;
  /** A full URL, in which * stands for any text. */
  url: string;
  status: number;
  headers: Header[];
  body: string;
}

// ---- storage ----

export const RULES_KEY = 'overrides';

export async function loadRules(): Promise<OverrideRule[]> {
  const stored = await chrome.storage.local.get<{ [RULES_KEY]?: OverrideRule[] }>(RULES_KEY);
  return stored[RULES_KEY] ?? [];
}

const storeRules = (rules: OverrideRule[]) => chrome.storage.local.set({ [RULES_KEY]: rules });

/** Updates a rule, or adds it first in the list, where it wins over older ones. */
export async function putRule(rule: OverrideRule): Promise<void> {
  const rules = await loadRules();
  const known = rules.some((r) => r.id === rule.id);
  await storeRules(known ? rules.map((r) => (r.id === rule.id ? rule : r)) : [rule, ...rules]);
}

export async function deleteRule(id: string): Promise<void> {
  await storeRules((await loadRules()).filter((r) => r.id !== id));
}

// ---- matching ----

const noHash = (url: string) => url.split('#')[0] ?? '';

export function matches(rule: OverrideRule, method: string, url: string): boolean {
  if (rule.method !== '*' && rule.method !== method.toUpperCase()) return false;
  const pattern = noHash(rule.url).split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${pattern}$`, 's').test(noHash(url));
}

export const findRule = (rules: OverrideRule[], method: string, url: string) => (
  rules.find((r) => r.enabled && matches(r, method, url)));

/** Chrome's own pattern syntax, where ? is also a wildcard. */
export const toUrlPattern = (url: string) => noHash(url).replace(/[\\?]/g, '\\$&');

// ---- creating and editing ----

// These describe the original bytes, or would put an old session back in the browser.
const NOT_COPIED = /^(content-encoding|content-length|transfer-encoding|connection|keep-alive|set-cookie)$/i;

export function ruleFromEntry({ request, response }: Pick<Entry, 'request' | 'response'>, body: string): OverrideRule {
  const headers = response.headers
    .filter((h) => !h.name.startsWith(':') && !NOT_COPIED.test(h.name))
    .map((h): Header => [h.name, h.value]);
  const has = (name: string) => headers.some(([n]) => n.toLowerCase() === name);
  if (!has('content-type')) headers.push(['content-type', 'application/json']);
  // Without this, a page can't read a response that failed or came from another site without CORS.
  const origin = request.headers.find((h) => h.name.toLowerCase() === 'origin')?.value;
  if (origin && !has('access-control-allow-origin')) {
    headers.push(['access-control-allow-origin', origin], ['access-control-allow-credentials', 'true']);
  }
  return {
    id: crypto.randomUUID(),
    enabled: true,
    method: request.method.toUpperCase(),
    url: noHash(request.url),
    status: response.status >= 200 ? response.status : 200, // 0 means the request failed
    headers,
    body,
  };
}

export const headersToText = (headers: Header[]) => headers.map(([name, value]) => `${name}: ${value}`).join('\n');

export function parseHeaders(text: string): Header[] {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = /^([!#$%&'*+.^_`|~\w-]+)\s*:\s*(.*)$/.exec(line);
    if (!m?.[1]) throw new Error(`This header should look like "Name: value": ${line}`);
    return [m[1], m[2] ?? ''];
  });
}

// ---- answering ----

/** Parameters for the DevTools protocol's Fetch.fulfillRequest. */
export function toFulfilment(rule: OverrideRule) {
  const noBody = [204, 205, 304].includes(rule.status);
  return {
    responseCode: rule.status,
    responseHeaders: rule.headers
      .filter(([name]) => !/^content-(length|encoding)$/i.test(name))
      .map(([name, value]) => ({
        name,
        // The body is always sent as UTF-8.
        value: /^content-type$/i.test(name) ? value.replace(/charset=[^;]*/i, 'charset=utf-8') : value,
      })),
    body: noBody ? '' : toBase64(rule.body),
  };
}
