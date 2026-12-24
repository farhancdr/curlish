import { toCurl } from './src/curl.js';
import { $, copyText, el, toast } from './src/dom.js';
import { fromHar } from './src/request.js';

let source;
let queued = false;

// `_resourceType` is what Chrome calls it: fetch, xhr, script, image and so on.
const typeOf = (entry) => entry._resourceType ?? '';
const isApi = (entry) => /^(fetch|xhr)$/i.test(typeOf(entry));

async function openInEditor(entry) {
  const result = await chrome.runtime.sendMessage({ type: 'open-request', request: fromHar(entry) })
    .catch((error) => ({ error: error.message }));
  if (!result?.ok) toast(`Couldn't open the request: ${result?.error ?? 'reopen DevTools and try again'}`);
}

const ACTIONS = {
  'Edit and repeat': openInEditor,
  'Copy as cURL': async (entry) => { await copyText(toCurl(fromHar(entry))); toast('cURL copied'); },
  'Copy URL': async (entry) => { await copyText(entry.request.url); toast('URL copied'); },
};

function openMenu(entry, row, x, y) {
  closeMenu();
  row.classList.add('active');
  const menu = $('#menu');
  menu.replaceChildren(...Object.entries(ACTIONS).map(([label, action]) => el('button', {
    role: 'menuitem', onclick: () => { closeMenu(); action(entry); },
  }, label)));
  menu.hidden = false;
  menu.style.left = `${Math.max(0, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
  menu.firstChild.focus();
}
function closeMenu() {
  $('#menu').hidden = true;
  document.querySelector('tr.active')?.classList.remove('active');
}

const rows = new WeakMap(); // reuse rows, so hovering and focus survive new requests arriving
function rowFor(entry) {
  if (rows.has(entry)) return rows.get(entry);
  const { request, response, time } = entry;
  const status = response.status;
  const row = el('tr', { tabIndex: 0, title: request.url },
    el('td', {}, el('span', { className: `method ${/^[A-Z]+$/.test(request.method) ? request.method : ''}` }, request.method)),
    el('td', { className: `num ${status >= 400 || !status ? 'bad' : status >= 300 ? 'redirect' : 'ok'}` }, status ? String(status) : 'failed'),
    el('td', {}, request.url),
    el('td', { className: 'hint' }, typeOf(entry)),
    el('td', { className: 'num' }, `${Math.round(time)} ms`),
    el('td', { className: 'a' }, el('button', { onclick: () => openInEditor(entry) }, 'Edit and repeat')));
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const box = row.getBoundingClientRect();
    openMenu(entry, row, e.clientX || box.left + 40, e.clientY || box.bottom);
  });
  row.addEventListener('dblclick', () => openInEditor(entry));
  row.addEventListener('keydown', (e) => {
    if (e.target !== row) return;
    if (e.key === 'Enter') openInEditor(entry);
    if (e.key === 'ArrowDown') row.nextElementSibling?.focus();
    if (e.key === 'ArrowUp') row.previousElementSibling?.focus();
  });
  rows.set(entry, row);
  return row;
}

function render() {
  queued = false;
  const filter = $('#filter').value.trim().toLowerCase();
  const apiOnly = $('#api-only').checked;
  const shown = source.entries.filter((e) => (!apiOnly || isApi(e))
    && `${e.request.method} ${e.request.url}`.toLowerCase().includes(filter));
  const list = $('#list');
  const wanted = shown.map(rowFor);
  const keep = new Set(wanted);
  [...list.children].forEach((row) => { if (!keep.has(row)) row.remove(); });
  wanted.forEach((row, i) => { if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null); });
  $('#count').textContent = `${shown.length} of ${source.entries.length} requests`;
  $('#empty').hidden = shown.length > 0;
  $('#empty').textContent = source.entries.length
    ? 'No requests match these filters.'
    : 'Reload the page or use it, and its requests will appear here. Right-click one to repeat it.';
}
function queueRender() {
  if (!queued) { queued = true; setTimeout(render, 50); }
}

function start() {
  source = window.curlishSource;
  source.onChange = queueRender;
  $('#filter').addEventListener('input', render);
  $('#api-only').addEventListener('change', render);
  $('#preserve').addEventListener('change', (e) => { source.preserve = e.target.checked; });
  $('#clear').addEventListener('click', () => { source.entries.length = 0; render(); });
  render();
}

document.addEventListener('click', (e) => { if (!e.target.closest('#menu')) closeMenu(); });
document.addEventListener('scroll', closeMenu, true);
window.addEventListener('blur', closeMenu);
$('#menu').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
  const step = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
  if (step) { e.preventDefault(); document.activeElement[step]?.focus(); }
});

if (window.curlishSource) start();
else window.addEventListener('curlish-source', start, { once: true });
