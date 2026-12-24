import { messageOf } from './lib/dom.ts';
import { listenForOverrides } from './lib/interceptor.ts';
import type { Handover, Message, OpenReply } from './lib/messages.ts';

const openEditor = (hash = '') => chrome.tabs.create({ url: chrome.runtime.getURL(`editor.html${hash}`) });

chrome.action.onClicked.addListener(() => openEditor());

listenForOverrides();

// The DevTools tab hands over a request here. It waits in session storage (memory only)
// until the new editor tab picks it up.
chrome.runtime.onMessage.addListener((message: Message, _sender, reply: (answer: OpenReply) => void) => {
  if (message.type !== 'open-request') return;
  const id = `import-${crypto.randomUUID()}`;
  chrome.storage.session.set({ [id]: { request: message.request, original: message.original } satisfies Handover })
    .then(() => openEditor(`#${id}`))
    .then(() => reply({ ok: true }), (error: unknown) => reply({ ok: false, error: messageOf(error) }));
  return true;
});
