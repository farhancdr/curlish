import { emptyRequest, fromHar, splitUrl } from './request.js';

// Opens a request in a new editor tab. Used by DevTools pages, which can't open tabs themselves.
export async function openRequest(request) {
  const result = await chrome.runtime.sendMessage({ type: 'open-request', request })
    .catch((error) => ({ error: error.message }));
  if (!result?.ok) throw new Error(result?.error ?? 'reopen DevTools and try again');
}

const noHash = (url) => url.split('#')[0];

// The Network tab's menu tells us only the URL that was clicked, so look up the request it belongs to.
export function requestForUrl(url, entries) {
  const matches = entries.filter((e) => noHash(e.request.url) === noHash(url));
  if (!matches.length) {
    return {
      ...emptyRequest(),
      ...splitUrl(url),
      warnings: ['Curlish has only the URL of this request, not its method, headers or body. It may still be running, or it started before DevTools was opened.'],
    };
  }
  const request = fromHar(matches.at(-1));
  const kinds = new Set(matches.map((e) => `${e.request.method} ${e.request.postData?.text ?? ''}`));
  if (kinds.size > 1) {
    request.warnings.push(`${kinds.size} different requests used this URL, and Chrome doesn't say which one you clicked. This is the latest. To pick another, use the Curlish tab in DevTools.`);
  }
  return request;
}
