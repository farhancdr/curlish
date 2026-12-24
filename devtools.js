// Runs as long as DevTools is open, so requests are recorded before the Curlish tab is first shown.
const MAX_ENTRIES = 1000;
const source = { entries: [], preserve: false, onChange: () => {} };

const isHttp = (entry) => /^https?:/i.test(entry.request.url);

chrome.devtools.network.getHAR((har) => {
  source.entries.unshift(...(har?.entries ?? []).filter(isHttp));
  source.onChange();
});
chrome.devtools.network.onRequestFinished.addListener((entry) => {
  if (!isHttp(entry)) return;
  source.entries.push(entry);
  if (source.entries.length > MAX_ENTRIES) source.entries.shift();
  source.onChange();
});
chrome.devtools.network.onNavigated.addListener(() => {
  if (source.preserve) return;
  source.entries.length = 0;
  source.onChange();
});

chrome.devtools.panels.create('Curlish', 'icons/32.png', 'panel.html', (panel) => {
  panel.onShown.addListener((win) => {
    if (win.curlishSource) return;
    win.curlishSource = source;
    win.dispatchEvent(new win.Event('curlish-source'));
  });
});
