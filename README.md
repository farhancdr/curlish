<div align="center">

<img src="icons/128.png" alt="Curlish icon" width="88">

# Curlish

**Paste a cURL command or pick a network request. Edit it. Send it again.**

A small, private request editor that lives in Chrome.

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest_V3-0b7a70)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-0b7a70)
![Build step: none](https://img.shields.io/badge/build_step-none-0b7a70)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b7a70)](LICENSE)

[Install](#install) · [Usage](#usage) · [Privacy](#privacy-and-permissions) · [Limitations](#limitations) · [Development](#development)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark.png">
  <img src="docs/images/editor-light.png" alt="The Curlish editor with a POST request on the left and its formatted JSON response on the right">
</picture>

</div>

## Features

- **Reads real cURL commands**, including Chrome's "Copy as cURL" for both bash and Windows cmd.
- **Splits them into parts you can edit:** params, headers, cookies, auth and body. Untick a row to leave it out.
- **Works from the Network tab:** right-click a request and choose *Open using Curlish*.
- **Sends what you see**, including headers web pages can't set, such as `Cookie`, `Origin` and `User-Agent`.
- **Formats JSON** without rounding large numbers, so 64-bit IDs stay exact.
- **Copies back to cURL** after your changes.
- **Keeps a local history** of your last 50 requests.
- **Follows your light or dark theme.**

## Install

Curlish isn't on the Chrome Web Store, so load it from source. It needs Chrome 116 or later.

1. Get the code:
   ```bash
   git clone https://github.com/farhancdr/curlish.git
   ```
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `curlish` folder.
4. If DevTools was already open, close and reopen it.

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

## Privacy and permissions

Curlish has no server, analytics or accounts. Requests go only to the address you send them to.

| Permission | Why it's needed |
| --- | --- |
| Access to all sites | To call any API without CORS blocking it |
| `declarativeNetRequestWithHostAccess` | To set headers such as `Cookie` and `Origin` on requests you send |
| `storage` | To keep your history on this computer |
| `clipboardWrite` | For the copy buttons |

- Only cookies shown in the editor are sent. Your browser's own cookies are never added.
- History is stored unencrypted and can include tokens. **Clear** removes it.

> [!TIP]
> A repeated request can carry your logged-in session. Check it for tokens before sharing it as cURL.

## Limitations

- Chrome can't send a body with `GET`, use a proxy, or ignore certificate errors.
- `Set-Cookie` is hidden from the response headers.
- Files have to be chosen again before sending.
- JSON bodies are re-indented when opened. This matters only if a request is signed over its exact bytes.

## Development

Plain JavaScript modules, with nothing to install or build. After a change, press the reload icon on the
extension's card in `chrome://extensions`. Run the tests with a recent version of Node.js:

```bash
npm test
```

| Path | What it does |
| --- | --- |
| `src/curl.js` | Reads and writes cURL commands |
| `src/request.js` | The request model, shared by everything else |
| `src/send.js` | Sends requests and sets restricted headers |
| `src/open.js` | Hands requests from DevTools to the editor |
| `editor.*` | The full-page editor |
| `devtools.*`, `panel.*` | Request recording and the DevTools tab |

Bug reports and ideas are welcome in [Issues](https://github.com/farhancdr/curlish/issues). For a cURL command that
isn't read correctly, include the command with any tokens removed.

## License

[MIT](LICENSE)
