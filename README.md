<div align="center">

<img src="public/icons/128.png" alt="Curlish icon" width="88">

# Curlish

**Paste a cURL command or pick a network request. Edit it. Send it again.**

A small, private request editor that lives in Chrome.

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest_V3-0b7a70)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-0b7a70)
![Runtime dependencies: none](https://img.shields.io/badge/runtime_dependencies-none-0b7a70)
[![Latest release](https://img.shields.io/github/v/release/farhancdr/curlish?color=0b7a70)](https://github.com/farhancdr/curlish/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b7a70)](LICENSE)

[Install](#install) · [Usage](#usage) · [Privacy](#privacy-and-permissions) · [Limitations](#limitations) · [Development](#development)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark.png">
  <img src="docs/images/editor-light.png" alt="The Curlish editor with saved requests in the sidebar, a POST request in the middle and its formatted JSON response on the right">
</picture>

</div>

## Features

- **Reads real cURL commands**, including Chrome's "Copy as cURL" for both bash and Windows cmd.
- **Splits them into parts you can edit:** params, headers, cookies, auth and body. Untick a row to leave it out.
- **Works from the Network tab:** right-click a request and choose *Open using Curlish*.
- **Sends what you see**, including headers web pages can't set, such as `Cookie`, `Origin` and `User-Agent`.
- **Formats JSON** without rounding large numbers, so 64-bit IDs stay exact.
- **Saves requests** by name, in folders, so you can run them again next week.
- **Refreshes expired logins** with the current cookies and token from your browser.
- **Overrides responses:** give a page an edited response to test errors, empty lists or feature flags.
- **Copies back to cURL** after your changes.
- **Keeps a local history** of your last 50 requests.
- **Follows your light or dark theme.**

## Install

You need Chrome 118 or later. Curlish isn't on the Chrome Web Store, so you load it yourself:

1. Download [**curlish.zip**](https://github.com/farhancdr/curlish/releases/latest/download/curlish.zip) and unzip it.
   Keep the `curlish` folder somewhere permanent, because Chrome loads the extension from there.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `curlish` folder.
4. If DevTools was already open, close and reopen it.

**To update,** replace the contents of that folder with the new version and press the reload icon on the extension's
card. Your saved requests are kept as long as the folder stays in the same place.

<details>
<summary>Build it from source instead</summary>

You need Node.js 24 or later.

```bash
git clone https://github.com/farhancdr/curlish.git
cd curlish
npm install
npm run build
```

Then load the `dist` folder in step 3.

</details>

## Usage

### Paste a cURL command

Click the toolbar icon, then **Paste cURL**. You can also paste straight into the URL field.

<img src="docs/images/paste.png" alt="The paste dialog holding a multi-line cURL command">

### Edit and send

Change anything, then press **Send** or <kbd>Cmd</kbd>/<kbd>Ctrl</kbd> + <kbd>Enter</kbd>.

<img src="docs/images/headers.png" alt="The Headers tab, with a tick box, name and value for each header">

### Repeat a request from DevTools

| Where | How |
| --- | --- |
| **Network** tab | Right-click a request, then **Open using Curlish** |
| **Curlish** tab (it may be under `»`) | Right-click a request, then **Edit and repeat**, or double-click it |

<img src="docs/images/devtools.png" alt="The Curlish tab in DevTools, with the right-click menu open on a POST request">

> [!NOTE]
> Chrome tells Curlish only the URL you clicked in the Network tab. If several different requests used that URL,
> the latest one opens, with a note. The Curlish tab always opens the exact request you pick.

### Compare responses

A request opened from DevTools brings its original response along. Change something, press **Send**, then open
**Compare** to see what's different. You can compare with the original or with the previous response.

<img src="docs/images/compare.png" width="560" alt="The Compare tab, showing the lines that changed between the first response and the new one">

### Copy as code

Press the arrow beside **Copy as cURL** to copy the request as JavaScript, Python or PowerShell.

<img src="docs/images/copy.png" width="558" alt="The copy menu, offering cURL, JavaScript, Python and PowerShell">

### Save a request

Press **Save**, or <kbd>Cmd</kbd>/<kbd>Ctrl</kbd> + <kbd>S</kbd>, and give it a name and an optional folder. An open
request is marked *edited* until you save it again. To rename, move or delete it, open it and press **Save**.

### Refresh an expired login

Press **Refresh login** in the Cookies or Auth tab. It's also offered when a response is `401` or `403`.

- **Cookies** come from your browser, so just be signed in to the site.
- **Tokens** come from requests DevTools has recorded. Keep DevTools open on the site while it loads some data.

Values are matched by name and site, and cookies you added yourself are kept.

### Look inside a token

If the token in the Auth tab is a JWT, its contents and expiry are shown below it. The tab says *expired* when it is.
The token is decoded on your computer, and its signature isn't checked.

<img src="docs/images/token.png" width="508" alt="The Auth tab, showing the contents of a token that expired 12 minutes ago and a Refresh login button">

### Back up or share saved requests

Press **Export** beside *Saved* to get a file with all your saved requests, and **Import** to add one. Requests you
already have are skipped.

Cookies, tokens and passwords are left out unless you tick the box. Curlish recognises them by name, so check the file
before sharing it if your URLs or bodies hold other private data.

<img src="docs/images/export.png" width="440" alt="The export dialog, with a tick box to include cookies, tokens and passwords">

### Override a response

In the **Curlish** tab in DevTools, right-click a request and choose **Override response**. Edit the status, body or
headers and save, then reload the page. The page gets your version until you turn it off.

<img src="docs/images/override.png" width="554" alt="The override editor in DevTools, giving a POST request a 402 card declined response">

- **The server isn't contacted** for an overridden request, so testing an error on `POST /orders` creates no order.
- Use `*` in the URL to match any text, such as `https://api.example.com/users/*`. A method of `*` matches all methods.
- Overrides work only in tabs where you switched them on, and stop when you close DevTools. Your rules are kept.
- Chrome shows a "Curlish started debugging this browser" banner while they're on. Pressing **Cancel** there turns them off.

## Privacy and permissions

Curlish has no server, analytics or accounts. Requests go only to the address you send them to.

| Permission | Why it's needed |
| --- | --- |
| Access to all sites | To call any API without CORS blocking it |
| `declarativeNetRequestWithHostAccess` | To set headers such as `Cookie` and `Origin` on requests you send |
| `storage` | To keep your history and saved requests on this computer |
| `debugger` | To override responses. Used only in tabs where you turn overrides on |
| `cookies` (optional) | Requested the first time you press **Refresh login** |

- The full [privacy policy](PRIVACY.md) lists what is stored and how to delete it.
- Only cookies shown in the editor are sent. Your browser's own cookies are added only when you press **Refresh login**.
- History, saved requests and overrides are stored unencrypted and can include tokens. **Clear** removes the history.

> [!TIP]
> A repeated request can carry your logged-in session. Check it for tokens before sharing it as cURL.

## Limitations

- Chrome can't send a body with `GET`, use a proxy, or ignore certificate errors.
- `Set-Cookie` is hidden from the response headers.
- Overrides don't reach requests made by service workers or by frames from other sites, and can't edit WebSockets.
- Files have to be chosen again before sending.
- JSON bodies are re-indented when opened. This matters only if a request is signed over its exact bytes.

## Development

Strict TypeScript, compiled by `tsc` alone: no bundler, no framework, and nothing third-party in the extension itself.

| Command | What it does |
| --- | --- |
| `npm run build` | Type-checks and creates a fresh `dist/` |
| `npm run dev` | Builds, then recompiles scripts as you edit. Restart it after changing `public/`. |
| `npm test` | Runs the unit tests, directly on the TypeScript source |

After a build, press the reload icon on the extension's card in `chrome://extensions`. If you changed DevTools code,
also close and reopen DevTools.

| Path | What it holds |
| --- | --- |
| `public/` | Manifest, HTML, CSS and icons, copied to `dist/` as they are |
| `src/editor.ts` | The full-page editor |
| `src/devtools.ts`, `src/panel.ts` | Request recording and the DevTools tab |
| `src/panel-overrides.ts` | The Overrides view in the DevTools tab |
| `src/background.ts` | Opens editor tabs and runs the interceptor |
| `src/lib/request.ts` | The request model and types, shared by everything else |
| `src/lib/curl.ts` | Reads and writes cURL commands |
| `src/lib/send.ts` | Sends requests and sets restricted headers |
| `src/lib/login.ts` | Finds current cookies and tokens |
| `src/lib/saved.ts`, `src/lib/history.ts` | Saved requests and history |
| `src/lib/overrides.ts` | Override rules: storing, matching and answering |
| `src/lib/interceptor.ts`, `src/lib/override-switch.ts` | Turn overrides on for a tab and answer its requests |
| `src/lib/open.ts`, `src/lib/messages.ts` | Hand requests from DevTools to the editor |
| `src/lib/dom.ts` | Small helpers for building the page |
| `dist/` | The built extension. Generated, so don't edit it. |

### Release a new version

1. Change `version` in `public/manifest.json`, then commit and push it.
2. Push a tag with the same number:
   ```bash
   git tag v1.2.1 && git push origin v1.2.1
   ```

GitHub Actions then runs the tests, builds the extension and publishes a release with `curlish.zip`.

Bug reports and ideas are welcome in [Issues](https://github.com/farhancdr/curlish/issues). For a cURL command that
isn't read correctly, include the command with any tokens removed.

## License

[MIT](LICENSE)
