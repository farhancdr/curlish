import { openRequest, requestForUrl } from './src/open.js';

// Runs as long as DevTools is open, so requests are recorded before the Curlish tab is first shown.
const MAX_ENTRIES = 1000;
const source = { entries: [], preserve: false, onChange: () => {} };

// Not cleared on navigation, because the Network tab may still list older requests.
const seen = [];

const isHttp = (entry) => /^https?:/i.test(entry.request.url);

chrome.devtools.network.getHAR((har) => {
  const earlier = (har?.entries ?? []).filter(isHttp);
  source.entries.unshift(...earlier);
  seen.unshift(...earlier);
  source.onChange();
});
chrome.devtools.network.onRequestFinished.addListener((entry) => {
  if (!isHttp(entry)) return;
  for (const list of [source.entries, seen]) {
    list.push(entry);
    if (list.length > MAX_ENTRIES) list.shift();
  }
  source.onChange();
});
chrome.devtools.network.onNavigated.addListener(() => {
  if (source.preserve) return;
  source.entries.length = 0;
  source.onChange();
});

// Adds "Open using Curlish" to the right-click menu of the Network tab.
chrome.devtools.panels.setOpenResourceHandler((resource) => {
  openRequest(requestForUrl(resource.url, seen)).catch((error) => console.error('Curlish:', error));
});

chrome.devtools.panels.create('Curlish', 'icons/32.png', 'panel.html', (panel) => {
  panel.onShown.addListener((win) => {
    if (win.curlishSource) return;
    win.curlishSource = source;
    win.dispatchEvent(new win.Event('curlish-source'));
  });
});
