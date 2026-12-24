const openEditor = (hash = '') => chrome.tabs.create({ url: chrome.runtime.getURL(`editor.html${hash}`) });

chrome.action.onClicked.addListener(() => openEditor());

// The DevTools tab hands over a request here. It waits in session storage (memory only)
// until the new editor tab picks it up.
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.type !== 'open-request') return;
  const id = `import-${crypto.randomUUID()}`;
  chrome.storage.session.set({ [id]: message.request })
    .then(() => openEditor(`#${id}`))
    .then(() => reply({ ok: true }), (error) => reply({ ok: false, error: error.message }));
  return true;
});
