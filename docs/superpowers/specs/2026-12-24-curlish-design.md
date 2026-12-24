# Curlish design

**Intent.** Paste a cURL command, see it broken into params, headers, cookies, auth and body, edit it, send it.
Also pick up any network request from the current page and repeat it with changes.

**Approaches considered**
- **Item in the Network tab's right-click menu (added after the first version).** `setOpenResourceHandler` adds
  "Open using Curlish". It passes only the URL, so the request is looked up among those recorded.
- **DevTools "Curlish" tab with its own right-click menu (chosen first).** Always knows the exact request.
- Paste only, via Chrome's "Copy as cURL": works too, but takes more steps on its own.

**Design**
- Strict TypeScript modules, Manifest V3. `tsc` compiles `src/` and `public/` is copied, both into `dist/`.
  No bundler, framework or runtime dependencies.
- `src/lib/request.ts` request model (URL/params, bodies, HAR import, headers to send). Pure, tested.
- `src/lib/curl.ts` cURL parser (bash and Windows cmd quoting) and generator. Pure, tested.
- `src/lib/send.ts` sends with `fetch`; headers fetch forbids (Cookie, Origin, ...) are set by a temporary
  declarativeNetRequest rule limited to this tab and the target origin.
- `editor.*` full-page editor; `devtools.*` and `panel.*` capture and list requests.
- Only cookies shown in the editor are sent. The browser's own are added only by **Refresh login**.
- History stays in `chrome.storage.local` and can be cleared.

**Added in 1.1**
- Saved requests: a name plus one optional folder, in `chrome.storage.local`. No nested folders.
- Refresh login: reads cookies for the URL and asks open DevTools windows for the newest login headers sent to the
  same origin. Considered recording tokens in the background instead; rejected so that nothing is collected unasked.

**Added in 1.2**
- Response overrides, using `chrome.debugger` and the DevTools protocol's Fetch domain. Considered patching `fetch` in
  the page instead: no banner or extra permission, but it misses XHR edge cases, documents and scripts.
- Requests are answered before they leave the browser, so overriding a POST has no side effects on the server.
- Each tab's DevTools page holds a port open while overrides are on. When it closes, the debugger is detached.

**Added in 1.3**
- Compare: a line diff (Myers) of formatted JSON or text. DevTools passes the original response to the editor through
  session storage, up to 2 MB. Responses are kept in memory only, so they are gone after a reload.
- Copy as code: JavaScript, Python and PowerShell. JSON is written as a literal only when that loses nothing.
- Tokens: JWTs are decoded, not verified.
- Export and import: one JSON file. Logins are emptied by default, but names are kept so Refresh login can fill them in.
  Imported files are rebuilt field by field, never trusted as they are.

**Non-goals.** Live request interception, environments, sync, accounts, proxy/TLS options.
