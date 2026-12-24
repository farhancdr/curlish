import type { ApiRequest, Header } from './request.ts';
import { buildUrl, effectiveHeaders, isTransportHeader, textBody, withScheme } from './request.ts';

// fetch() refuses to set these, so a declarativeNetRequest rule sets them instead.
export const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-.*|cookie2?|date|dnt|origin|permissions-policy|referer|user-agent|via|proxy-.*|sec-.*)$/i;

export interface ApiResponse {
  status: number;
  statusText: string;
  headers: Header[];
  /** The Content-Type header, or ''. */
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
  ms: number;
  /** The final URL, or '' when there was no redirect. */
  redirectedTo: string;
  /** Headers in the request that Chrome doesn't let us set. */
  skipped: string[];
}

async function setHeaderRule(tabId: number, url: string, headers: Header[]): Promise<void> {
  const hasOrigin = headers.some(([name]) => name.toLowerCase() === 'origin');
  const requestHeaders: chrome.declarativeNetRequest.ModifyHeaderInfo[] = headers
    .map(([header, value]) => ({ header, operation: 'set', value }));
  // Otherwise Chrome would announce this extension as the origin.
  if (!hasOrigin) requestHeaders.push({ header: 'origin', operation: 'remove' });
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: [{
      id: tabId,
      action: { type: 'modifyHeaders', requestHeaders },
      condition: {
        // Only this tab and this exact origin, so a redirect elsewhere never receives the cookies.
        tabIds: [tabId],
        urlFilter: `|${new URL(url).origin}/`,
        resourceTypes: ['xmlhttprequest'],
      },
    }],
  });
}

function buildBody(req: ApiRequest): string | FormData | undefined {
  if (req.body.mode !== 'multipart') return textBody(req) || undefined;
  const form = new FormData();
  for (const field of req.body.fields.filter((f) => f.enabled && f.key)) {
    if (field.type !== 'file') form.append(field.key, field.value);
    else if (field.file) form.append(field.key, field.file);
    else throw new Error(`Choose a file for "${field.key}" in the Body tab, or untick it.`);
  }
  return form;
}

export async function send(req: ApiRequest, signal: AbortSignal): Promise<ApiResponse> {
  let url: string;
  try { url = new URL(withScheme(buildUrl(req).trim())).href; } catch { throw new Error('This URL is not valid.'); }
  if (!/^https?:/.test(url)) throw new Error('Only http and https URLs can be sent.');
  const body = buildBody(req);
  if (body !== undefined && /^(GET|HEAD)$/.test(req.method)) {
    throw new Error(`Chrome can't send a body with ${req.method}. Change the method, or set Body to None.`);
  }

  const all = effectiveHeaders(req);
  const headers = new Headers();
  const special: Header[] = [];
  const skipped: string[] = [];
  for (const [name, value] of all) {
    if (isTransportHeader(name)) skipped.push(name);
    else if (FORBIDDEN.test(name)) special.push([name, value]);
    else {
      try { headers.append(name, value); } catch { throw new Error(`The header "${name}" has characters that aren't allowed.`); }
    }
  }

  const tabId = (await chrome.tabs.getCurrent())?.id;
  if (tabId === undefined) throw new Error('Open Curlish in a tab to send requests.');
  await setHeaderRule(tabId, url, special);
  try {
    const started = performance.now();
    const response = await fetch(url, {
      method: req.method, headers, body, signal,
      credentials: 'omit', // only the cookies shown in the editor are sent
      cache: 'no-store',
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
      type: response.headers.get('content-type') ?? '',
      bytes,
      ms: Math.round(performance.now() - started),
      redirectedTo: response.redirected ? response.url : '',
      skipped,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error(`No response from ${new URL(url).host}. Check the address, your connection, and that the server's certificate is valid.`);
  } finally {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] });
  }
}
