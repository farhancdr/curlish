# Curlish privacy policy

Last updated: 24 December 2026

Curlish is a Chrome extension for viewing, editing and repeating HTTP requests. Everything it handles stays on your
computer, except the requests you choose to send. The developer receives no data: there is no Curlish server, account,
analytics or advertising.

## What Curlish handles, and why

| Data | When | Where it is kept |
| --- | --- | --- |
| Requests you paste or open, including URLs, headers, cookies, tokens and bodies | When you open one in the editor | In the tab until you close it |
| Requests you send, up to the last 50 | When you press **Send** | On your computer, until you clear the history |
| Requests you save | When you press **Save** | On your computer, until you delete them |
| Network requests of a page | Only while DevTools is open on that page | In memory, until you close DevTools |
| Responses to requests you open or send | While you view them | In memory, until you close the browser at the latest |
| Overrides you create | When you save one | On your computer, until you delete them |
| Your browser's cookies for one site | Only when you press **Refresh login**, after Chrome asks for your permission | In the request you refreshed |

Data on your computer is kept in Chrome's extension storage and is not encrypted. It can include passwords and tokens
if your requests do.

## Who receives data

- **The address in a request** receives that request when you press **Send**, as with any API client.
- **Nobody else.** Data is never sold, used for advertising or credit decisions, or sent to the developer or anyone else.
- **Files you export** go only where you put them. Cookies, tokens and passwords are left out by default, recognised by
  their names.

## Deleting your data

- **Clear** removes the history. Saved requests and overrides each have a **Delete** button.
- Removing the extension from Chrome deletes everything it stored.

## Limited use

Curlish's use of information received from Chrome APIs adheres to the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq),
including the Limited Use requirements.

## Changes and questions

Changes to this policy are published on this page, and its history is public. For questions,
[open an issue](https://github.com/farhancdr/curlish/issues). Please don't include tokens or cookies.
