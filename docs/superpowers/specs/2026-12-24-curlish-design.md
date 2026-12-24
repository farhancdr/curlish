# Curlish design

**Intent.** Paste a cURL command, see it broken into params, headers, cookies, auth and body, edit it, send it.
Also pick up any network request from the current page and repeat it with changes.

**Approaches considered**
- Item in the Network tab's right-click menu: what was asked for, but Chrome has no API for it.
- **DevTools "Curlish" tab with its own right-click menu (chosen).** Same requests, same gesture.
- Paste only, via Chrome's "Copy as cURL": works too, but takes more steps on its own.

**Design**
- Plain JavaScript modules, Manifest V3, no build step, no dependencies.
- `src/request.js` request model (URL/params, bodies, HAR import, headers to send). Pure, tested.
- `src/curl.js` cURL parser (bash and Windows cmd quoting) and generator. Pure, tested.
- `src/send.js` sends with `fetch`; headers fetch forbids (Cookie, Origin, ...) are set by a temporary
  declarativeNetRequest rule limited to this tab and the target origin.
- `editor.*` full-page editor; `devtools.*` and `panel.*` capture and list requests.
- The browser's own cookies are never attached; only cookies shown in the editor are sent.
- History stays in `chrome.storage.local` and can be cleared.

**Non-goals.** Collections, environments, sync, accounts, proxy/TLS options.
