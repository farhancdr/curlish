import type { Entry } from 'har-format';
import { messageOf } from './dom.ts';
import { type OpenReply, sendMessage } from './messages.ts';
import { recordResponse } from './recorded.ts';
import { type ApiRequest, emptyRequest, fromHar, splitUrl } from './request.ts';

// Opens a request in a new editor tab. Used by DevTools pages, which can't open tabs themselves.
export async function openRequest(request: ApiRequest, entry?: Entry): Promise<void> {
  const original = entry && await recordResponse(entry).catch(() => undefined); // nice to have, not needed
  const result = await sendMessage<OpenReply>({ type: 'open-request', request, original })
    .catch((error: unknown): OpenReply => ({ ok: false, error: messageOf(error) }));
  if (!result.ok) throw new Error(result.error);
}

const noHash = (url: string) => url.split('#')[0];

// The Network tab's menu tells us only the URL that was clicked, so look up the request it belongs to.
export function requestForUrl<E extends Pick<Entry, 'request'>>(url: string, entries: E[]): { request: ApiRequest; entry?: E } {
  const matches = entries.filter((e) => noHash(e.request.url) === noHash(url));
  const latest = matches.at(-1);
  if (!latest) {
    return { request: {
      ...emptyRequest(),
      ...splitUrl(url),
      warnings: ['Curlish has only the URL of this request, not its method, headers or body. It may still be running, or it started before DevTools was opened.'],
    } };
  }
  const request = fromHar(latest);
  const kinds = new Set(matches.map((e) => `${e.request.method} ${e.request.postData?.text ?? ''}`));
  if (kinds.size > 1) {
    request.warnings.push(`${kinds.size} different requests used this URL, and Chrome doesn't say which one you clicked. This is the latest. To pick another, use the Curlish tab in DevTools.`);
  }
  return { request, entry: latest };
}
