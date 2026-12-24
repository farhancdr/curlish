import { compareView, isDifferent, readResponse } from './compare.ts';
import { CODE_FORMATS } from './lib/code.ts';
import { parseCurl } from './lib/curl.ts';
import { $, copyText, el, formatSize, highlightJson, messageOf, toast } from './lib/dom.ts';
import { addHistory, clearHistory, loadHistory, toPlain } from './lib/history.ts';
import { decodeJwt, relativeTime } from './lib/jwt.ts';
import { applyLogin, findLogin } from './lib/login.ts';
import type { Handover } from './lib/messages.ts';
import { toResponse } from './lib/recorded.ts';
import type { ApiRequest, Auth, BodyMode, RawType, Row } from './lib/request.ts';
import { autoContentType, buildUrl, dropHeader, emptyRequest, formatJson, isJson, RAW_TYPES, splitUrl } from './lib/request.ts';
import { addSaved, deleteSaved, groupByFolder, isChanged, loadSaved, putSaved, type SavedEntry } from './lib/saved.ts';
import { type ApiResponse, send } from './lib/send.ts';
import { fromFile, onlyNew, toFile } from './lib/transfer.ts';

const HIGHLIGHT_LIMIT = 300_000; // colouring more than this makes the page sluggish

type Tab = 'params' | 'headers' | 'cookies' | 'auth' | 'body';

const methodInput = $<HTMLInputElement>('#method');
const urlInput = $<HTMLInputElement>('#url');
const pasteDialog = $<HTMLDialogElement>('#paste');
const pasteText = $<HTMLTextAreaElement>('#paste-text');
const saveDialog = $<HTMLDialogElement>('#save-dialog');
const saveForm = $<HTMLFormElement>('#save-form');
const saveName = $<HTMLInputElement>('#save-name');
const saveFolder = $<HTMLInputElement>('#save-folder');
const exportDialog = $<HTMLDialogElement>('#export-dialog');
const copyMenu = $('#copy-menu');

let req = emptyRequest();
let tab: Tab = 'params';
let sending: AbortController | null = null; // set while a request is running
let imageUrl = '';
let saved: SavedEntry[] = []; // every saved request
let savedId: string | null = null; // the one that is open, if any

// Responses to the open request. They are gone after a reload.
let original: ApiResponse | null = null; // the one DevTools recorded, or else the first one
let recorded = false; // whether `original` came from DevTools
let previous: ApiResponse | null = null;
let latest: ApiResponse | null = null;

// ---- loading a request into the editor ----

function load(next: ApiRequest, id: string | null = null, response: ApiResponse | null = null): void {
  sending?.abort();
  savedId = id;
  original = latest = response;
  recorded = response !== null;
  previous = null;
  req = next;
  if (req.body.mode === 'raw' && req.body.rawType === 'json' && isJson(req.body.raw)) {
    req.body.raw = formatJson(req.body.raw);
  }
  tab = req.body.mode !== 'none' ? 'body' : req.params.length || !req.headers.length ? 'params' : 'headers';
  methodInput.value = req.method;
  showMethod();
  showUrl();
  renderWarnings();
  renderTabs();
  renderPane();
  renderIdle();
  saveDraft();
}

const looksLikeCurl = (text: string) => /^\s*([$%>]\s+)?curl(\.exe)?\s/i.test(text);

function importCurl(text: string): void {
  load(parseCurl(text));
  toast('Request opened');
}

// Survives a page reload, but not closing the tab.
function saveDraft() {
  try {
    sessionStorage.setItem('draft', JSON.stringify({ request: toPlain(req), savedId }));
  } catch { /* too large to keep */ }
  markSaved();
}

function changed() {
  renderTabs();
  saveDraft();
}

// ---- top bar ----

function showUrl() { urlInput.value = buildUrl(req); }
function showMethod() { methodInput.className = /^[A-Z]+$/.test(req.method) ? req.method : ''; }

function renderWarnings() {
  $('#warnings').replaceChildren(...req.warnings.map((text) => el('p', {}, text, el('button', {
    className: 'link', type: 'button',
    onclick: () => { req.warnings = req.warnings.filter((w) => w !== text); renderWarnings(); saveDraft(); },
  }, 'Dismiss'))));
}

methodInput.addEventListener('input', () => { req.method = methodInput.value.trim().toUpperCase(); showMethod(); saveDraft(); });
methodInput.addEventListener('focus', () => { methodInput.value = ''; }); // so the list shows every method
methodInput.addEventListener('blur', () => { req.method ||= 'GET'; methodInput.value = req.method; showMethod(); });

urlInput.addEventListener('input', () => {
  const disabled = req.params.filter((p) => !p.enabled);
  Object.assign(req, splitUrl(urlInput.value));
  req.params.push(...disabled);
  if (tab === 'params') renderPane();
  changed();
});
urlInput.addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text') ?? '';
  if (!looksLikeCurl(text)) return;
  e.preventDefault();
  try { importCurl(text); } catch (error) { openPaste(text, messageOf(error)); }
});
$('#bar').addEventListener('submit', (e) => { e.preventDefault(); if (sending) sending.abort(); else run(); });

async function copyAs({ label, write }: typeof CODE_FORMATS[number]): Promise<void> {
  if (!req.base.trim()) { urlInput.focus(); toast('Enter a URL first'); return; }
  let code;
  try { code = write(req); } catch (error) { toast(`Couldn't write this request as ${label}: ${messageOf(error)}`); return; }
  await copyText(code);
  toast(`${label} copied`);
}
$('#copy').addEventListener('click', () => copyAs(CODE_FORMATS[0]));
copyMenu.append(...CODE_FORMATS.map((format) => el('button', {
  type: 'button', role: 'menuitem', onclick: () => { copyMenu.hidePopover(); void copyAs(format); },
}, format.label)));
copyMenu.addEventListener('toggle', () => {
  if (!copyMenu.matches(':popover-open')) return;
  const box = $('#copy-more').getBoundingClientRect();
  copyMenu.style.top = `${box.bottom + 4}px`;
  copyMenu.style.left = `${Math.max(4, box.right - copyMenu.offsetWidth)}px`;
  copyMenu.querySelector('button')?.focus();
});
copyMenu.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...copyMenu.querySelectorAll('button')];
  const at = items.findIndex((item) => item === document.activeElement);
  items.at((at + (e.key === 'ArrowDown' ? 1 : -1)) % items.length)?.focus();
});

// ---- request tabs ----

const TABS: Record<Tab, string> = { params: 'Params', headers: 'Headers', cookies: 'Cookies', auth: 'Auth', body: 'Body' };

function tabCount(id: Tab): string {
  if (id === 'auth') return req.auth.type === 'none' ? '' : tokenExpired() ? 'expired' : '•';
  if (id === 'body') return req.body.mode === 'none' ? '' : '•';
  return String(req[id].filter((r) => r.enabled).length || '');
}

function makeTabs<Id extends string>(
  nav: HTMLElement, tabs: Partial<Record<Id, string>>, selected: Id, onSelect: (id: Id) => void,
  count: (id: Id) => string = () => '',
): void {
  const ids = Object.keys(tabs) as Id[];
  const hadFocus = nav.contains(document.activeElement);
  nav.replaceChildren(...ids.map((id) => el('button', {
    type: 'button', role: 'tab', 'aria-selected': String(id === selected), tabIndex: id === selected ? 0 : -1,
    onclick: () => onSelect(id),
  }, tabs[id] ?? '', el('span', { className: 'count' }, count(id)))));
  nav.onkeydown = (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const next = ids.at((ids.indexOf(selected) + step) % ids.length);
    if (step && next) onSelect(next);
  };
  if (hadFocus) nav.querySelector<HTMLElement>('[aria-selected=true]')?.focus();
}

function renderTabs() {
  makeTabs($('#tabs'), TABS, tab, (id) => { tab = id; renderTabs(); renderPane(); }, tabCount);
}

function renderPane() {
  const pane = $('#pane');
  if (tab === 'params') pane.replaceChildren(rowsTable(req.params, { onChange: () => { showUrl(); changed(); } }));
  if (tab === 'headers') pane.replaceChildren(rowsTable(req.headers, { onChange: changed }));
  if (tab === 'cookies') {
    pane.replaceChildren(el('div', { className: 'options' },
      el('span', { className: 'hint' }, 'Only cookies listed here are sent.'), refreshButton('link push')),
    rowsTable(req.cookies, { onChange: changed }));
  }
  if (tab === 'auth') pane.replaceChildren(...authPane());
  if (tab === 'body') pane.replaceChildren(...bodyPane());
}

// An editable key/value table with a blank last row for adding.
function rowsTable(rows: Row[], { onChange, files = false }: { onChange: () => void; files?: boolean }) {
  const tbody = el('tbody');

  const addRow = (existing?: Row) => {
    let isNew = !existing;
    const item: Row = existing ?? { key: '', value: '', enabled: true, ...(files && { type: 'text' }) };
    const tr = el('tr', { className: item.enabled ? '' : 'off' });
    const edited = () => {
      delete item.raw; // from now on, encode what was typed
      if (isNew) {
        isNew = false;
        rows.push(item);
        tick.disabled = remove.disabled = false;
        addRow();
      }
      onChange();
    };
    const tick = el('input', { type: 'checkbox', checked: item.enabled, disabled: isNew, 'aria-label': 'Include',
      onchange: () => { item.enabled = tick.checked; tr.className = item.enabled ? '' : 'off'; onChange(); } });
    const text = (field: 'key' | 'value', placeholder: string) => {
      const input = el('input', { value: item[field], placeholder, 'aria-label': placeholder, spellcheck: false, autocomplete: 'off',
        oninput: () => { item[field] = input.value; edited(); } });
      return input;
    };
    const remove = el('button', { type: 'button', title: 'Remove', 'aria-label': 'Remove', disabled: isNew,
      onclick: () => { rows.splice(rows.indexOf(item), 1); tr.remove(); onChange(); } }, '×');

    const valueCell = el('td');
    const showValue = () => {
      if (item.type !== 'file') { valueCell.replaceChildren(text('value', 'Value')); return; }
      const name = item.file?.name ?? item.fileName;
      const picker = el('input', { type: 'file', 'aria-label': 'File', onchange: () => {
        item.file = picker.files?.[0];
        item.fileName = item.file?.name ?? '';
        edited();
      } });
      valueCell.replaceChildren(
        ...(name ? [el('span', { className: 'filename' }, item.file ? `Selected: ${name}` : `Choose again: ${name}`)] : []),
        picker);
    };
    showValue();

    tr.append(el('td', { className: 'tick' }, tick), el('td', {}, text('key', 'Name')));
    if (files) {
      const kind = el('select', { 'aria-label': 'Type', onchange: () => { item.type = kind.value as Row['type']; showValue(); edited(); } },
        el('option', { value: 'text' }, 'Text'), el('option', { value: 'file' }, 'File'));
      kind.value = item.type ?? 'text';
      tr.append(el('td', {}, kind));
    }
    tr.append(valueCell, el('td', { className: 'del' }, remove));
    tbody.append(tr);
  };

  rows.forEach((item) => addRow(item));
  addRow();
  return el('table', { className: 'rows' },
    el('thead', {}, el('tr', {}, el('th', { className: 'tick' }), el('th', { className: 'name' }, 'Name'),
      ...(files ? [el('th', { className: 'kind' }, 'Type')] : []), el('th', {}, 'Value'), el('th', { className: 'del' }))),
    tbody);
}

function radios<Id extends string>(name: string, options: Record<Id, string>, value: Id, onPick: (id: Id) => void) {
  return (Object.keys(options) as Id[]).map((id) => el('label', {},
    el('input', { type: 'radio', name, checked: id === value, onchange: () => onPick(id) }), options[id]));
}

// ---- tokens ----

const openToken = () => (req.auth.type === 'bearer' ? decodeJwt(req.auth.token) : null);
function tokenExpired(): Date | null {
  const expires = openToken()?.expires;
  return expires && expires.getTime() <= Date.now() ? expires : null;
}

function tokenDetails(): Node[] {
  const jwt = openToken();
  if (!jwt) return [];
  const { expires } = jwt;
  const expired = tokenExpired();
  const code = (text: string) => { const pre = el('pre'); pre.append(highlightJson(text)); return pre; };
  return [
    el('p', { className: expired ? 'error' : '' }, expires
      ? `${expired ? 'Expired' : 'Expires'} ${relativeTime(expires)}, ${expires.toLocaleString()}`
      : 'This token has no expiry date.', ...(expired ? [refreshButton()] : [])),
    el('h3', {}, 'Contents'), code(jwt.payload),
    el('details', {}, el('summary', {}, 'Header'), code(jwt.header)),
    el('p', { className: 'hint' }, 'Only decoded. The signature was not checked.'),
  ];
}

function authPane() {
  const { auth } = req;
  const token = el('div', { className: 'token' }, ...tokenDetails());
  const field = (key: 'username' | 'password' | 'token', label: string) => {
    const input = el('input', { value: auth[key], spellcheck: false, autocomplete: 'off',
      oninput: () => { auth[key] = input.value; token.replaceChildren(...tokenDetails()); changed(); } });
    return el('label', {}, label, input);
  };
  const options = el('div', { className: 'options' }, ...radios<Auth['type']>('auth', { none: 'None', bearer: 'Bearer token', basic: 'Basic' },
    auth.type, (type) => { auth.type = type; changed(); renderPane(); }));
  options.append(refreshButton('link push'));
  if (auth.type === 'none') return [options, el('p', { className: 'message' }, 'No Authorization header is added.')];
  return [options, el('div', { className: 'fields' },
    ...(auth.type === 'bearer' ? [field('token', 'Token')] : [field('username', 'Username'), field('password', 'Password')])), token];
}

// ---- refresh login ----

function refreshButton(className = '') {
  return el('button', { type: 'button', className, onclick: refreshLogin,
    title: 'Use the current cookies and token for this site from your browser' }, 'Refresh login');
}

async function refreshLogin() {
  const target = req;
  let login;
  try { login = await findLogin(target); } catch (error) {
    toast(target.base ? `Couldn't refresh the login: ${messageOf(error)}` : 'Enter a URL first');
    return;
  }
  if (target !== req) return; // another request was opened meanwhile
  const result = applyLogin(req, login.cookies, login.headers);
  const updated = [
    ...(result.cookies ? [`${result.cookies} ${result.cookies === 1 ? 'cookie' : 'cookies'}`] : []),
    ...result.headers,
  ];
  const help = 'Sign in to the site in Chrome. If it uses a token, also keep DevTools open there while it loads some data. Then press Refresh login again.';
  req.warnings = req.warnings.filter((w) => !w.endsWith(help));
  if (updated.length) toast(`Updated ${updated.join(', ')}`);
  else req.warnings.push(`${result.found ? 'This request already has the latest login Curlish can find.' : 'No login found for this site.'} ${help}`);
  renderWarnings();
  renderPane();
  changed();
}

const RAW_LABELS: Record<RawType, string> = { json: 'JSON', text: 'Text', xml: 'XML', html: 'HTML', javascript: 'JavaScript' };

function bodyPane() {
  const { body } = req;
  const pick = (mode: BodyMode) => {
    // Keep the pairs when switching between the two kinds of form.
    if (mode === 'multipart' || mode === 'urlencoded') body.fields.forEach((f) => { f.type ??= 'text'; });
    body.mode = mode;
    dropHeader(req, 'content-type'); // the old one described the old body
    changed();
    renderPane();
  };
  const options = el('div', { className: 'options' },
    ...radios<BodyMode>('body', { none: 'None', raw: 'Raw', urlencoded: 'URL-encoded form', multipart: 'Multipart form' }, body.mode, pick));
  if (body.mode === 'none') return [options, el('p', { className: 'message' }, 'This request has no body.')];

  if (body.mode !== 'raw') {
    const files = body.mode === 'multipart';
    return [options, rowsTable(body.fields, { files, onChange: changed })];
  }

  const type = el('select', { 'aria-label': 'Body type', onchange: () => {
    body.rawType = type.value as RawType;
    dropHeader(req, 'content-type');
    changed();
    renderPane();
  } }, ...(Object.keys(RAW_TYPES) as RawType[]).map((id) => el('option', { value: id }, RAW_LABELS[id])));
  type.value = body.rawType;
  options.append(type);

  const back = el('pre', { 'aria-hidden': 'true' });
  const area = el('textarea', { value: body.raw, spellcheck: false, 'aria-label': 'Body' });
  const paint = () => {
    const colour = body.rawType === 'json' && area.value.length < HIGHLIGHT_LIMIT;
    // The extra line keeps both layers the same height while scrolling.
    back.replaceChildren(colour ? highlightJson(area.value) : area.value, '\n\n');
    back.scrollTop = area.scrollTop;
    back.scrollLeft = area.scrollLeft;
  };
  area.addEventListener('input', () => { body.raw = area.value; paint(); saveDraft(); });
  area.addEventListener('scroll', () => { back.scrollTop = area.scrollTop; back.scrollLeft = area.scrollLeft; });
  if (body.rawType === 'json') {
    options.append(el('button', { type: 'button', className: 'link push', onclick: () => {
      try { area.value = body.raw = formatJson(area.value); paint(); saveDraft(); } catch (error) { toast(`Not valid JSON: ${messageOf(error)}`); }
    } }, 'Format JSON'));
  }
  paint();
  // An untouched Content-Type is worked out from the body type.
  const own = req.headers.some((h) => h.enabled && h.key.toLowerCase() === 'content-type');
  if (!own) options.append(el('span', { className: 'hint' }, `Content-Type: ${autoContentType(body)}`));
  return [options, el('div', { className: 'code' }, back, area)];
}

// ---- response ----

function showResponse(...nodes: Node[]): void {
  URL.revokeObjectURL(imageUrl);
  $('#response').replaceChildren(...nodes);
}

// What to show while nothing is being sent.
function renderIdle() {
  if (latest) { renderResponse(latest); return; }
  const blank = !req.base;
  showResponse(el('div', { className: 'empty' },
    el('h2', {}, blank ? 'Start with a cURL command' : 'Ready to send'),
    el('p', { className: 'hint' }, blank
      ? 'Paste one here, or open DevTools on any page and right-click a request in the Curlish tab.'
      : 'Change anything you like, then press Send to see the response.'),
    ...(blank ? [el('button', { type: 'button', className: 'primary', onclick: () => openPaste() }, 'Paste cURL')] : [])));
}

const statusClass = (status: number) => (status >= 400 || !status ? 'bad' : status >= 300 ? 'redirect' : 'ok');

async function run() {
  if (!req.base.trim()) { urlInput.focus(); toast('Enter a URL first'); return; }
  const controller = new AbortController();
  const sent = req;
  sending = controller;
  $('#send').textContent = 'Cancel';
  const comparing = $('#response').querySelector('[aria-selected=true]')?.textContent?.startsWith('Compare');
  showResponse(el('div', { className: 'empty' }, el('p', { className: 'hint' }, 'Waiting for the response…')));
  let status = 0;
  try {
    const response = await send(sent, controller.signal);
    status = response.status;
    if (sent === req) {
      previous = latest;
      latest = response;
      original ??= response;
      renderResponse(response, comparing);
    }
  } catch (error) {
    if (sent !== req) return;
    if (error instanceof Error && error.name === 'AbortError') { renderIdle(); return; }
    showResponse(el('div', { className: 'empty' }, el('h2', {}, 'Request not completed'), el('p', { className: 'error' }, messageOf(error))));
  } finally {
    if (sending === controller) { sending = null; $('#send').textContent = 'Send'; }
  }
  await addHistory(sent, status);
  renderHistory();
}

type View = 'pretty' | 'raw' | 'headers' | 'compare';

function renderResponse(res: ApiResponse, comparing = false): void {
  const { text, isImage, isText, json } = readResponse(res);

  // What this response can be compared with.
  const others = new Map<string, ApiResponse>();
  if (original && original !== res) others.set(recorded ? 'Original from DevTools' : 'First response', original);
  if (previous && previous !== original) others.set('Previous response', previous);
  let other = [...others.keys()][0] ?? '';

  const output = el('div', { className: 'output' });
  const nav = el('nav', { role: 'tablist' });
  const views: Partial<Record<View, string>> = {
    ...((json || isImage) && { pretty: isImage ? 'Preview' : 'Pretty' }),
    raw: 'Raw',
    headers: 'Headers',
    ...(others.size && { compare: 'Compare' }),
  };
  const show = (view: View) => {
    makeTabs(nav, views, view, show, (id) => {
      if (id === 'headers') return String(res.headers.length);
      const base = id === 'compare' && others.get(other);
      return base ? (isDifferent(base, res) ? 'changed' : 'same') : '';
    });
    output.scrollTop = 0;
    if (view === 'compare') {
      const pick = el('select', { 'aria-label': 'Compare with', onchange: () => { other = pick.value; show('compare'); } },
        ...[...others.keys()].map((name) => el('option', { value: name }, name)));
      pick.value = other;
      const base = others.get(other);
      output.replaceChildren(el('div', { className: 'options' }, el('label', {}, 'Compared with', pick),
        el('span', { className: 'hint' }, '- before, + now')), ...(base ? compareView(base, res) : []));
    } else if (view === 'headers') {
      output.replaceChildren(el('table', {}, el('tbody', {}, ...res.headers.map(([k, v]) => el('tr', {}, el('td', {}, k), el('td', {}, v))))));
    } else if (!res.bytes.length) output.replaceChildren(el('p', { className: 'message' }, 'The response has no body.'));
    else if (view === 'pretty' && isImage) {
      URL.revokeObjectURL(imageUrl);
      imageUrl = URL.createObjectURL(new Blob([res.bytes], { type: res.type }));
      output.replaceChildren(el('img', { src: imageUrl, alt: 'Response image' }));
    } else if (!isText) output.replaceChildren(el('p', { className: 'message' }, `Binary data, ${formatSize(res.bytes.length)}. It can't be shown as text.`));
    else if (view === 'pretty') {
      const pretty = formatJson(text);
      output.replaceChildren(el('pre', {}, pretty.length < HIGHLIGHT_LIMIT ? highlightJson(pretty) : pretty));
    } else output.replaceChildren(el('pre', {}, text));
  };

  const expired = tokenExpired();
  showResponse(
    el('div', { className: 'summary' },
      el('strong', { className: statusClass(res.status) }, `${res.status} ${res.statusText}`.trim()),
      el('span', {}, `${res.ms} ms`), el('span', {}, formatSize(res.bytes.length)),
      ...(isText && text ? [el('button', { type: 'button', className: 'link', onclick: async () => {
        await copyText(json ? formatJson(text) : text);
        toast('Response copied');
      } }, 'Copy')] : [])),
    ...(recorded && res === original ? [el('p', { className: 'note' }, 'This is the original response, recorded by DevTools. Press Send to get a new one and compare them.')] : []),
    ...(res.redirectedTo ? [el('p', { className: 'note' }, `Redirected to ${res.redirectedTo}`)] : []),
    ...(res.skipped.length ? [el('p', { className: 'note' }, `Chrome sets these headers itself, so yours were not used: ${res.skipped.join(', ')}`)] : []),
    ...(res.status === 401 || res.status === 403 ? [el('div', { className: 'note login' },
      expired ? `The token in this request expired ${relativeTime(expired)}.` : 'The login in this request may have expired.', refreshButton())] : []),
    nav, output);
  show(comparing && others.size ? 'compare' : json || isImage ? 'pretty' : 'raw');
}

// ---- history ----

async function renderHistory() {
  const entries = await loadHistory();
  $('#clear-history').hidden = !entries.length;
  $('#history-empty').hidden = entries.length > 0;
  $('#history').replaceChildren(...entries.map(({ time, status, request }) => {
    const url = request.base.replace(/^[a-z]+:\/\//i, '');
    const slash = url.indexOf('/');
    return el('li', {}, el('button', { type: 'button', title: `${buildUrl(request)}\n${new Date(time).toLocaleString()}`,
      onclick: () => load(structuredClone(request)) },
    el('span', { className: `method ${/^[A-Z]+$/.test(request.method) ? request.method : ''}` }, request.method),
    el('span', { className: 'path' }, slash < 0 ? '/' : url.slice(slash)),
    el('span', { className: `status ${statusClass(status)}` }, status ? String(status) : 'failed'),
    el('span', { className: 'host' }, slash < 0 ? url : url.slice(0, slash))));
  }));
}
$('#clear-history').addEventListener('click', async () => { await clearHistory(); renderHistory(); });
chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'local') { renderHistory(); renderSaved(); } });

// ---- saved requests ----

const openEntry = () => saved.find((e) => e.id === savedId);

async function renderSaved() {
  saved = await loadSaved();
  const closed = new Set([...document.querySelectorAll<HTMLElement>('#saved details:not([open])')].map((d) => d.dataset.folder));
  $('#saved-empty').hidden = saved.length > 0;
  $('#export').hidden = !saved.length;
  $('#saved').replaceChildren(...groupByFolder(saved).map(([folder, entries]) => {
    const list = el('ol', {}, ...entries.map((entry) => {
      const { method } = entry.request;
      const button = el('button', { type: 'button', title: buildUrl(entry.request), onclick: () => load(structuredClone(entry.request), entry.id) },
        el('span', { className: `method ${/^[A-Z]+$/.test(method) ? method : ''}` }, method),
        el('span', { className: 'label' }, entry.name), el('span', { className: 'changed' }));
      button.dataset.id = entry.id;
      return el('li', {}, button);
    }));
    if (!folder) return list;
    const details = el('details', { open: !closed.has(folder) }, el('summary', {}, folder), list);
    details.dataset.folder = folder;
    return details;
  }));
  markSaved();
}

// Highlights the open request and says when it has unsaved edits.
function markSaved() {
  const entry = openEntry();
  for (const button of document.querySelectorAll<HTMLElement>('#saved li button')) {
    const isOpen = button.dataset.id === entry?.id;
    button.toggleAttribute('aria-current', isOpen);
    const changedLabel = button.querySelector('.changed');
    if (changedLabel) changedLabel.textContent = entry && isOpen && isChanged(entry, req) ? 'edited' : '';
  }
}

function openSave() {
  if (!req.base.trim()) { urlInput.focus(); toast('Enter a URL first'); return; }
  const entry = openEntry();
  $('#save-title').textContent = entry ? 'Saved request' : 'Save request';
  saveName.value = entry?.name ?? (req.base.replace(/^[a-z]+:\/\/[^/]*\/?/i, '') || req.base).slice(0, 120);
  saveFolder.value = entry?.folder ?? '';
  $('#folders').replaceChildren(...groupByFolder(saved).filter(([f]) => f).map(([f]) => el('option', { value: f })));
  $('#save-delete').hidden = $('#save-new').hidden = !entry;
  $('#save-error').textContent = '';
  saveDialog.showModal();
  saveName.select();
}

async function save(id: string | undefined, name: string, folder: string): Promise<void> {
  const entry = await putSaved({ id, name, folder, req });
  savedId = entry.id;
  saveDraft();
  await renderSaved();
  toast('Request saved');
}

const saveProblem = (error: unknown) => (/quota/i.test(messageOf(error))
  ? 'There is no space left. Clear the history or delete a saved request, then try again.'
  : `Couldn't save: ${messageOf(error)}`);

async function submitSave(id?: string): Promise<void> {
  if (!saveForm.reportValidity()) return;
  const name = saveName.value.trim();
  if (!name) { $('#save-error').textContent = 'Enter a name.'; return; }
  try {
    await save(id, name, saveFolder.value.trim());
    saveDialog.close();
  } catch (error) {
    $('#save-error').textContent = saveProblem(error);
  }
}

$('#save').addEventListener('click', openSave);
saveForm.addEventListener('submit', (e) => { e.preventDefault(); submitSave(openEntry()?.id); });
$('#save-new').addEventListener('click', () => submitSave());
$('#save-cancel').addEventListener('click', () => saveDialog.close());
$('#save-delete').addEventListener('click', async () => {
  const entry = openEntry();
  if (!entry || !confirm(`Delete "${entry.name}"? This can't be undone.`)) return;
  await deleteSaved(entry.id);
  savedId = null;
  saveDraft();
  await renderSaved();
  saveDialog.close();
  toast('Request deleted');
});

// ---- export and import ----

const plural = (count: number) => `${count} ${count === 1 ? 'request' : 'requests'}`;

$('#export').addEventListener('click', () => {
  $<HTMLInputElement>('#export-login').checked = false; // sharing a login should always be a fresh choice
  $('#export-title').textContent = `Export ${plural(saved.length)}`;
  exportDialog.showModal();
});
$('#export-cancel').addEventListener('click', () => exportDialog.close());
$('#export-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = toFile(saved, $<HTMLInputElement>('#export-login').checked);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  el('a', { href: url, download: `curlish-requests-${new Date().toLocaleDateString('sv')}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  exportDialog.close();
});

const importInput = $<HTMLInputElement>('#import-file');
$('#import-saved').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  importInput.value = ''; // so the same file can be picked again
  if (!file) return;
  let incoming;
  try { incoming = fromFile(await file.text()); } catch (error) { toast(messageOf(error)); return; }
  const added = onlyNew(incoming, await loadSaved());
  try { await addSaved(added); } catch (error) { toast(saveProblem(error)); return; }
  await renderSaved();
  const known = incoming.length - added.length;
  toast(`Imported ${plural(added.length)}${known ? `. ${known} already saved` : ''}`);
});

// ---- paste dialog ----

function openPaste(text = '', error = '') {
  pasteText.value = text;
  $('#paste-error').textContent = error;
  if (!pasteDialog.open) pasteDialog.showModal();
  pasteText.focus();
}
function acceptPaste() {
  try {
    importCurl(pasteText.value);
    pasteDialog.close();
  } catch (error) {
    $('#paste-error').textContent = messageOf(error);
  }
}
$('#import').addEventListener('click', () => openPaste());
$('#paste-ok').addEventListener('click', acceptPaste);

document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 's' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
    e.preventDefault(); // instead of Chrome's "save page"
    if (document.querySelector('dialog[open]')) return;
    const entry = openEntry();
    if (entry) save(entry.id, entry.name, entry.folder).catch(() => openSave());
    else openSave();
    return;
  }
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
  e.preventDefault();
  if (pasteDialog.open) acceptPaste();
  else if (saveDialog.open) submitSave(openEntry()?.id);
  else if (exportDialog.open) $<HTMLFormElement>('#export-form').requestSubmit();
  else if (!sending) run();
});
// Pasting anywhere outside a field opens the command.
document.addEventListener('paste', (e) => {
  if (e.target instanceof Element && e.target.closest('input, textarea')) return;
  const text = e.clipboardData?.getData('text') ?? '';
  if (!looksLikeCurl(text)) return;
  try { importCurl(text); } catch (error) { openPaste(text, messageOf(error)); }
});

// ---- start ----

async function start() {
  const id = location.hash.slice(1);
  if (id.startsWith('import-')) {
    history.replaceState(null, '', location.pathname);
    const { [id]: handover } = await chrome.storage.session.get<Record<string, Handover>>(id);
    await chrome.storage.session.remove(id);
    if (handover) { load(handover.request, null, handover.original && toResponse(handover.original)); return; }
  }
  const draft = JSON.parse(sessionStorage.getItem('draft') ?? 'null') as { request: ApiRequest; savedId: string | null } | null;
  load(draft?.request ?? emptyRequest(), draft?.savedId);
}
start();
renderSaved();
renderHistory();
