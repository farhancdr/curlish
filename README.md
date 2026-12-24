# Curlish

A Chrome extension that opens cURL commands and network requests in an editor, so you can change and resend them.

## Install
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. If DevTools was already open, close and reopen it.

After changing the code, press the reload icon on the extension's card.

## Use
- **Paste cURL:** click the toolbar icon, then **Paste cURL**. Pasting into the URL field works too.
- **Repeat a request:** open DevTools on a page, choose the **Curlish** tab (it may be under `»`),
  then right-click a request and choose **Edit and repeat**. Double-click does the same.
- **Send:** press Send, or Cmd/Ctrl+Enter.

Chrome does not let extensions add items to the Network tab's own right-click menu. From there, use
Copy > Copy as cURL and paste it into Curlish.

## Good to know
- Only the cookies shown in the editor are sent. Your browser's own cookies are never added.
- History (last 50 requests) stays on this computer, unencrypted, and can include tokens. **Clear** removes it.
- JSON bodies are re-indented when opened, which matters only if the request is signed over its exact bytes.
- Chrome can't send a body with GET, use a proxy, or ignore certificate errors. `Set-Cookie` is hidden from the response headers.
- Files have to be chosen again before sending.

## Develop
No build step or dependencies. Run the parser tests with `npm test`.
