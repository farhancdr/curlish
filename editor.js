import { parseCurl, toCurl } from './src/curl.js';
import { $, copyText, el, formatSize, highlightJson, toast } from './src/dom.js';
import { addHistory, clearHistory, loadHistory, toPlain } from './src/history.js';
import { autoContentType, buildUrl, dropHeader, emptyRequest, formatJson, isJson, RAW_TYPES, splitUrl } from './src/request.js';
import { send } from './src/send.js';

const HIGHLIGHT_LIMIT = 300_000; // colouring more than this makes the page sluggish

let req = emptyRequest();
let tab = 'params';
let sending = null; // AbortController while a request is running
let imageUrl = '';

// ---- loading a request into the editor ----

function load(next) {
  sending?.abort();
  req = next;
  if (req.body.mode === 'raw' && req.body.rawType === 'json' && isJson(req.body.raw)) {
    req.body.raw = formatJson(req.body.raw);
  }
  tab = req.body.mode !== 'none' ? 'body' : req.params.length || !req.headers.length ? 'params' : 'headers';
  $('#method').value = req.method;
  showMethod();
  showUrl();
  renderWarnings();
  renderTabs();
  renderPane();
  renderEmptyResponse();
  saveDraft();
}

const looksLikeCurl = (text) => /^\s*([$%>]\s+)?curl(\.exe)?\s/i.test(text);

function importCurl(text) {
  load(parseCurl(text));
  toast('Request opened');
}

// Survives a page reload, but not closing the tab.
function saveDraft() {
  try { sessionStorage.setItem('draft', JSON.stringify(toPlain(req))); } catch { /* too large to keep */ }
}

function changed() {
  renderTabs();
  saveDraft();
}

// ---- top bar ----

function showUrl() { $('#url').value = buildUrl(req); }
function showMethod() { $('#method').className = /^[A-Z]+$/.test(req.method) ? req.method : ''; }

function renderWarnings() {
  $('#warnings').replaceChildren(...req.warnings.map((text) => el('p', {}, text, el('button', {
    className: 'link', type: 'button',
    onclick: () => { req.warnings = req.warnings.filter((w) => w !== text); renderWarnings(); saveDraft(); },
  }, 'Dismiss'))));
}

$('#method').addEventListener('input', (e) => { req.method = e.target.value.trim().toUpperCase(); showMethod(); saveDraft(); });
$('#method').addEventListener('focus', (e) => { e.target.value = ''; }); // so the list shows every method
$('#method').addEventListener('blur', (e) => { req.method ||= 'GET'; e.target.value = req.method; showMethod(); });

$('#url').addEventListener('input', (e) => {
  const disabled = req.params.filter((p) => !p.enabled);
  Object.assign(req, splitUrl(e.target.value));
  req.params.push(...disabled);
  if (tab === 'params') renderPane();
  changed();
});
$('#url').addEventListener('paste', (e) => {
  const text = e.clipboardData.getData('text');
  if (!looksLikeCurl(text)) return;
  e.preventDefault();
  try { importCurl(text); } catch (error) { openPaste(text, error.message); }
});
$('#bar').addEventListener('submit', (e) => { e.preventDefault(); if (sending) sending.abort(); else run(); });
$('#copy').addEventListener('click', async () => { await copyText(toCurl(req)); toast('cURL copied'); });

// ---- request tabs ----

const TABS = { params: 'Params', headers: 'Headers', cookies: 'Cookies', auth: 'Auth', body: 'Body' };

function tabCount(id) {
  if (id === 'auth') return req.auth.type === 'none' ? '' : '•';
  if (id === 'body') return req.body.mode === 'none' ? '' : '•';
  return req[id].filter((r) => r.enabled).length || '';
}

function makeTabs(nav, tabs, selected, onSelect, count = () => '') {
  const hadFocus = nav.contains(document.activeElement);
  nav.replaceChildren(...Object.entries(tabs).map(([id, label]) => el('button', {
    type: 'button', role: 'tab', 'aria-selected': String(id === selected), tabIndex: id === selected ? 0 : -1,
    onclick: () => onSelect(id),
  }, label, el('span', { className: 'count' }, String(count(id))))));
  nav.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const ids = Object.keys(tabs);
    onSelect(ids[(ids.indexOf(selected) + step + ids.length) % ids.length]);
  };
  if (hadFocus) nav.querySelector('[aria-selected=true]').focus();
}

function renderTabs() {
  makeTabs($('#tabs'), TABS, tab, (id) => { tab = id; renderTabs(); renderPane(); }, tabCount);
}

function renderPane() {
  const pane = $('#pane');
  if (tab === 'params') pane.replaceChildren(rowsTable(req.params, { onChange: () => { showUrl(); changed(); } }));
  if (tab === 'headers') pane.replaceChildren(rowsTable(req.headers, { onChange: changed }));
  if (tab === 'cookies') pane.replaceChildren(rowsTable(req.cookies, { onChange: changed }));
  if (tab === 'auth') pane.replaceChildren(...authPane());
  if (tab === 'body') pane.replaceChildren(...bodyPane());
}

// An editable key/value table with a blank last row for adding.
function rowsTable(rows, { onChange, files = false }) {
  const tbody = el('tbody');

  const addRow = (item) => {
    let isNew = !item;
    item ??= { key: '', value: '', enabled: true, ...(files && { type: 'text' }) };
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
    const text = (field, placeholder) => el('input', { value: item[field], placeholder, 'aria-label': placeholder, spellcheck: false, autocomplete: 'off',
      oninput: (e) => { item[field] = e.target.value; edited(); } });
    const remove = el('button', { type: 'button', title: 'Remove', 'aria-label': 'Remove', disabled: isNew,
      onclick: () => { rows.splice(rows.indexOf(item), 1); tr.remove(); onChange(); } }, '×');

    const valueCell = el('td');
    const showValue = () => {
      if (item.type !== 'file') { valueCell.replaceChildren(text('value', 'Value')); return; }
      const name = item.file?.name ?? item.fileName;
      valueCell.replaceChildren(
        ...(name ? [el('span', { className: 'filename' }, item.file ? `Selected: ${name}` : `Choose again: ${name}`)] : []),
        el('input', { type: 'file', 'aria-label': 'File', onchange: (e) => {
          [item.file] = e.target.files;
          item.fileName = item.file?.name ?? '';
          edited();
        } }));
    };
    showValue();

    tr.append(el('td', { className: 'tick' }, tick), el('td', {}, text('key', 'Name')));
    if (files) {
      const kind = el('select', { 'aria-label': 'Type', onchange: () => { item.type = kind.value; showValue(); edited(); } },
        el('option', { value: 'text' }, 'Text'), el('option', { value: 'file' }, 'File'));
      kind.value = item.type;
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

function radios(name, options, value, onPick) {
  return Object.entries(options).map(([id, label]) => el('label', {},
    el('input', { type: 'radio', name, checked: id === value, onchange: () => onPick(id) }), label));
}

function authPane() {
  const { auth } = req;
  const field = (key, label) => el('label', {}, label, el('input', { value: auth[key], spellcheck: false, autocomplete: 'off',
    oninput: (e) => { auth[key] = e.target.value; saveDraft(); } }));
  const options = el('div', { className: 'options' }, ...radios('auth', { none: 'None', bearer: 'Bearer token', basic: 'Basic' },
    auth.type, (type) => { auth.type = type; changed(); renderPane(); }));
  if (auth.type === 'none') return [options, el('p', { className: 'message' }, 'No Authorization header is added.')];
  return [options, el('div', { className: 'fields' },
    ...(auth.type === 'bearer' ? [field('token', 'Token')] : [field('username', 'Username'), field('password', 'Password')]))];
}

function bodyPane() {
  const { body } = req;
  const pick = (mode) => {
    // Keep the pairs when switching between the two kinds of form.
    if (mode === 'multipart' || mode === 'urlencoded') body.fields.forEach((f) => { f.type ??= 'text'; });
    body.mode = mode;
    dropHeader(req, 'content-type'); // the old one described the old body
    changed();
    renderPane();
  };
  const options = el('div', { className: 'options' },
    ...radios('body', { none: 'None', raw: 'Raw', urlencoded: 'URL-encoded form', multipart: 'Multipart form' }, body.mode, pick));
  if (body.mode === 'none') return [options, el('p', { className: 'message' }, 'This request has no body.')];

  if (body.mode !== 'raw') {
    const files = body.mode === 'multipart';
    return [options, rowsTable(body.fields, { files, onChange: changed })];
  }

  const type = el('select', { 'aria-label': 'Body type', onchange: () => {
    body.rawType = type.value;
    dropHeader(req, 'content-type');
    changed();
    renderPane();
  } }, ...Object.keys(RAW_TYPES).map((id) => el('option', { value: id }, { json: 'JSON', xml: 'XML', html: 'HTML', text: 'Text', javascript: 'JavaScript' }[id])));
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
      try { area.value = body.raw = formatJson(area.value); paint(); saveDraft(); } catch (error) { toast(`Not valid JSON: ${error.message}`); }
    } }, 'Format JSON'));
  }
  paint();
  // An untouched Content-Type is worked out from the body type.
  const own = req.headers.some((h) => h.enabled && h.key.toLowerCase() === 'content-type');
  if (!own) options.append(el('span', { className: 'hint' }, `Content-Type: ${autoContentType(body)}`));
  return [options, el('div', { className: 'code' }, back, area)];
}

// ---- response ----

function showResponse(...nodes) {
  URL.revokeObjectURL(imageUrl);
  $('#response').replaceChildren(...nodes);
}

function renderEmptyResponse() {
  const blank = !req.base;
  showResponse(el('div', { className: 'empty' },
    el('h2', {}, blank ? 'Start with a cURL command' : 'Ready to send'),
    el('p', { className: 'hint' }, blank
      ? 'Paste one here, or open DevTools on any page and right-click a request in the Curlish tab.'
      : 'Change anything you like, then press Send to see the response.'),
    ...(blank ? [el('button', { type: 'button', className: 'primary', onclick: () => openPaste() }, 'Paste cURL')] : [])));
}

const statusClass = (status) => (status >= 400 || !status ? 'bad' : status >= 300 ? 'redirect' : 'ok');

async function run() {
  if (!req.base.trim()) { $('#url').focus(); toast('Enter a URL first'); return; }
  const controller = new AbortController();
  const sent = req;
  sending = controller;
  $('#send').textContent = 'Cancel';
  showResponse(el('div', { className: 'empty' }, el('p', { className: 'hint' }, 'Waiting for the response…')));
  let status = 0;
  try {
    const response = await send(sent, controller.signal);
    status = response.status;
    if (sent === req) renderResponse(response);
  } catch (error) {
    if (sent !== req) return;
    if (error.name === 'AbortError') { renderEmptyResponse(); return; }
    showResponse(el('div', { className: 'empty' }, el('h2', {}, 'Request not completed'), el('p', { className: 'error' }, error.message)));
  } finally {
    if (sending === controller) { sending = null; $('#send').textContent = 'Send'; }
  }
  await addHistory(sent, status);
  renderHistory();
}

function renderResponse(res) {
  const charset = /charset="?([^";]+)/i.exec(res.type)?.[1];
  let decoder;
  try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
  const text = decoder.decode(res.bytes);
  const isImage = /^image\//i.test(res.type);
  const isText = !isImage && !text.slice(0, 2000).includes('\0');
  const json = isText && /^\s*[[{"]/.test(text) && isJson(text);

  const output = el('div', { className: 'output' });
  const nav = el('nav', { role: 'tablist' });
  const views = {
    ...((json || isImage) && { pretty: isImage ? 'Preview' : 'Pretty' }),
    raw: 'Raw',
    headers: 'Headers',
  };
  const show = (view) => {
    makeTabs(nav, views, view, show, (id) => (id === 'headers' ? res.headers.length : ''));
    output.scrollTop = 0;
    if (view === 'headers') {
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

  showResponse(
    el('div', { className: 'summary' },
      el('strong', { className: statusClass(res.status) }, `${res.status} ${res.statusText}`.trim()),
      el('span', {}, `${res.ms} ms`), el('span', {}, formatSize(res.bytes.length)),
      ...(isText && text ? [el('button', { type: 'button', className: 'link', onclick: async () => {
        await copyText(json ? formatJson(text) : text);
        toast('Response copied');
      } }, 'Copy')] : [])),
    ...(res.redirectedTo ? [el('p', { className: 'note' }, `Redirected to ${res.redirectedTo}`)] : []),
    ...(res.skipped.length ? [el('p', { className: 'note' }, `Chrome sets these headers itself, so yours were not used: ${res.skipped.join(', ')}`)] : []),
    nav, output);
  show(Object.keys(views)[0]);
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
chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'local') renderHistory(); });

// ---- paste dialog ----

function openPaste(text = '', error = '') {
  $('#paste-text').value = text;
  $('#paste-error').textContent = error;
  if (!$('#paste').open) $('#paste').showModal();
  $('#paste-text').focus();
}
function acceptPaste() {
  try {
    importCurl($('#paste-text').value);
    $('#paste').close();
  } catch (error) {
    $('#paste-error').textContent = error.message;
  }
}
$('#import').addEventListener('click', () => openPaste());
$('#paste-ok').addEventListener('click', acceptPaste);

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
  e.preventDefault();
  if ($('#paste').open) acceptPaste();
  else if (!sending) run();
});
// Pasting anywhere outside a field opens the command.
document.addEventListener('paste', (e) => {
  if (e.target.closest?.('input, textarea')) return;
  const text = e.clipboardData.getData('text');
  if (!looksLikeCurl(text)) return;
  try { importCurl(text); } catch (error) { openPaste(text, error.message); }
});

// ---- start ----

async function start() {
  const id = location.hash.slice(1);
  if (id.startsWith('import-')) {
    history.replaceState(null, '', location.pathname);
    const { [id]: request } = await chrome.storage.session.get(id);
    await chrome.storage.session.remove(id);
    if (request) { load(request); return; }
  }
  const draft = sessionStorage.getItem('draft');
  load(draft ? JSON.parse(draft) : emptyRequest());
}
start();
renderHistory();
