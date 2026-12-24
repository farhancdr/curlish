# Chrome Web Store listing

Everything to paste into the [developer dashboard](https://chrome.google.com/webstore/devconsole).
Build the package with `npm run package`, then upload `curlish-store.zip`.

## Store listing tab

**Description**

```text
Something looks wrong in an API call. Change one field and send it again, without leaving Chrome.

Curlish opens any request from DevTools, or any cURL command you paste, in a clear editor. Edit it, send it, and see what changed.

GET A REQUEST
• Right-click a request in the Network tab and choose "Open using Curlish"
• Or pick one in the Curlish tab in DevTools
• Or paste a cURL command

EDIT AND SEND
• Parameters, headers, cookies, authorization and body, each in its own tab
• JSON, text, URL-encoded and multipart form bodies
• Compare the new response with the original, line by line
• Copy the request as cURL, JavaScript, Python or PowerShell

KEEP WORKING WHEN YOUR LOGIN EXPIRES
• See what is inside a JWT and when it expires
• "Refresh login" brings in the current cookies and token from your browser

SAVE AND SHARE
• Save requests in folders
• Export them to share with your team. Cookies, tokens and passwords are left out by default

TEST ERRORS
• Override a response to see how your page handles a 402, a 500 or an empty list
• The server isn't contacted, so nothing is ordered, charged or deleted

PRIVATE
No account, no server and no tracking. Requests go only where you send them, and your data stays on your computer.

Curlish is free and open source: https://github.com/farhancdr/curlish

GOOD TO KNOW
• Chrome shows a "started debugging this browser" banner while overrides are on. It goes away when you turn them off.
• Curlish is an independent project and isn't affiliated with cURL or Postman.
```

**Category:** Developer Tools
**Language:** English

| Field | File or value |
| --- | --- |
| Store icon | `icon-128.png` |
| Screenshots, in this order | `1-editor.jpg`, `2-compare.jpg`, `3-devtools.jpg`, `4-override.jpg`, `5-token.jpg` |
| Small promo tile | `promo.jpg` |
| Homepage URL | https://github.com/farhancdr/curlish |
| Support URL | https://github.com/farhancdr/curlish/issues |
| Mature content | No |

## Privacy tab

**Single purpose**

```text
Curlish helps web developers debug the HTTP requests of their web pages: view a request, edit it, send it again, and check how the page handles different responses.
```

**Permission justifications**

`storage`

```text
Keeps the user's request history, saved requests and response overrides on their own computer.
```

`declarativeNetRequestWithHostAccess`

```text
When the user presses Send, some headers they entered (such as Cookie, Origin, Referer and User-Agent) can't be set by fetch(). A temporary session rule sets them. It applies only to Curlish's own tab and the address of that request, and is removed when the request finishes.
```

`debugger`

```text
Lets the user override a response, to test how their page handles errors. Replacing a response body requires the Fetch domain of the DevTools protocol, and no other extension API can do it. The debugger is attached only to a tab where the user has switched overrides on in Curlish's DevTools panel, and is detached when they switch it off or close DevTools.
```

`cookies` (optional)

```text
Requested only when the user presses "Refresh login". It reads the cookies of the one site the open request is for, to replace expired cookies in that request.
```

Host permission (`<all_urls>`)

```text
Curlish is an API client: the user decides which address to send a request to, so it can't be known in advance. Access is used to send the request the user wrote and read its response, and to override responses in tabs where they turned that on. Curlish has no content scripts and doesn't change pages on its own.
```

**Remote code:** No, I am not using remote code.

**Data usage.** Google asks for this even when data stays on the user's computer. Tick:

- **Authentication information:** requests can contain passwords, tokens and cookies.
- **Web history:** the DevTools tab lists the addresses a page requests.
- **Website content:** requests and responses are shown.

Then tick all three certifications. They are true: data isn't sold, isn't used for anything unrelated, and isn't used for
credit decisions.

**Privacy policy URL**

```text
https://github.com/farhancdr/curlish/blob/main/PRIVACY.md
```

## Distribution tab

Free, public, all regions.
