import type { Entry } from 'har-format';
import type { RequestSource } from './devtools.ts';
import { toCurl } from './lib/curl.ts';
import { $, copyText, el, messageOf, toast } from './lib/dom.ts';
import { openRequest } from './lib/open.ts';
import { overrideEntry, renderOverrides, startOverrides } from './panel-overrides.ts';
import { fromHar } from './lib/request.ts';

let source: RequestSource;
let queued = false;

// `_resourceType` is what Chrome calls it: fetch, xhr, script, image and so on.
const typeOf = (entry: Entry) => entry._resourceType ?? '';
const isApi = (entry: Entry) => /^(fetch|xhr)$/i.test(typeOf(entry));

async function openInEditor(entry: Entry): Promise<void> {
  try { await openRequest(fromHar(entry), entry); } catch (error) { toast(`Couldn't open the request: ${messageOf(error)}`); }
}

const ACTIONS: Record<string, (entry: Entry) => Promise<void>> = {
  'Edit and repeat': openInEditor,
  'Override response': async (entry) => { showView('overrides'); await overrideEntry(entry); },
  'Copy as cURL': async (entry) => { await copyText(toCurl(fromHar(entry))); toast('cURL copied'); },
  'Copy URL': async (entry) => { await copyText(entry.request.url); toast('URL copied'); },
};

function showView(view: 'requests' | 'overrides'): void {
  for (const id of ['requests', 'overrides']) {
    $(`#${id}`).hidden = id !== view;
    $(`#tab-${id}`).setAttribute('aria-selected', String(id === view));
  }
}

function openMenu(entry: Entry, row: HTMLElement, x: number, y: number): void {
  closeMenu();
  row.classList.add('active');
  const menu = $('#menu');
  const items = Object.entries(ACTIONS).map(([label, action]) => el('button', {
    role: 'menuitem', onclick: () => { closeMenu(); action(entry); },
  }, label));
  menu.replaceChildren(...items);
  menu.hidden = false;
  menu.style.left = `${Math.max(0, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
  items[0]?.focus();
}
function closeMenu() {
  $('#menu').hidden = true;
  document.querySelector('tr.active')?.classList.remove('active');
}

const focusElement = (node?: Element | null) => { if (node instanceof HTMLElement) node.focus(); };

const rows = new WeakMap<Entry, HTMLElement>(); // reuse rows, so hovering and focus survive new requests arriving
function rowFor(entry: Entry): HTMLElement {
  const existing = rows.get(entry);
  if (existing) return existing;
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
    if (e.key === 'ArrowDown') focusElement(row.nextElementSibling);
    if (e.key === 'ArrowUp') focusElement(row.previousElementSibling);
  });
  rows.set(entry, row);
  return row;
}

function render() {
  queued = false;
  renderOverrides();
  const filter = $<HTMLInputElement>('#filter').value.trim().toLowerCase();
  const apiOnly = $<HTMLInputElement>('#api-only').checked;
  const shown = source.entries.filter((e) => (!apiOnly || isApi(e))
    && `${e.request.method} ${e.request.url}`.toLowerCase().includes(filter));
  const list = $('#list');
  const wanted = shown.map(rowFor);
  const keep = new Set<Element>(wanted);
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

function start(): void {
  if (!window.curlishSource) return;
  source = window.curlishSource;
  source.onChange = queueRender;
  void startOverrides(source.overrides);
  $('#tab-requests').addEventListener('click', () => showView('requests'));
  $('#tab-overrides').addEventListener('click', () => showView('overrides'));
  $('#filter').addEventListener('input', render);
  $('#api-only').addEventListener('change', render);
  const preserve = $<HTMLInputElement>('#preserve');
  preserve.addEventListener('change', () => { source.preserve = preserve.checked; });
  $('#clear').addEventListener('click', () => { source.entries.length = 0; render(); });
  render();
}

document.addEventListener('click', (e) => { if (!(e.target instanceof Element && e.target.closest('#menu'))) closeMenu(); });
document.addEventListener('scroll', closeMenu, true);
window.addEventListener('blur', closeMenu);
$('#menu').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const current = document.activeElement;
  focusElement(e.key === 'ArrowDown' ? current?.nextElementSibling : current?.previousElementSibling);
});

if (window.curlishSource) start();
else window.addEventListener('curlish-source', start, { once: true });
