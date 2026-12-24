// The Overrides view of the DevTools tab: the switch, the list of rules and the rule editor.
import type { Entry } from 'har-format';
import { $, el, messageOf, toast } from './lib/dom.ts';
import type { OverrideSwitch } from './lib/override-switch.ts';
import { deleteRule, headersToText, loadRules, type OverrideRule, parseHeaders, putRule, RULES_KEY, ruleFromEntry } from './lib/overrides.ts';
import { formatJson, isJson } from './lib/request.ts';

const dialog = $<HTMLDialogElement>('#rule-dialog');
const methodInput = $<HTMLInputElement>('#rule-method');
const urlInput = $<HTMLInputElement>('#rule-url');
const statusInput = $<HTMLInputElement>('#rule-status');
const bodyInput = $<HTMLTextAreaElement>('#rule-body');
const headersInput = $<HTMLTextAreaElement>('#rule-headers');
const switchInput = $<HTMLInputElement>('#overrides-on');

let toggle: OverrideSwitch;
let rules: OverrideRule[] = [];
let editing: OverrideRule | null = null;

function describeState(): string {
  if (toggle.problem) return `Overrides are off. ${toggle.problem}`;
  if (toggle.state === 'starting') return 'Turning on…';
  if (toggle.state === 'on') return 'On for this tab until you turn it off or close DevTools.';
  return rules.length ? 'Off. The page gets real responses.' : '';
}

export function renderOverrides(): void {
  const active = toggle.state === 'on' ? rules.filter((r) => r.enabled).length : 0;
  $('#override-count').textContent = active ? `${active} on` : '';
  switchInput.checked = toggle.state !== 'off';
  $('#override-state').textContent = describeState();
  $('#override-state').classList.toggle('error', toggle.problem !== '');
  $('#no-rules').hidden = rules.length > 0;

  $('#rules').replaceChildren(...rules.map((rule) => {
    const enabled = el('input', { type: 'checkbox', checked: rule.enabled, 'aria-label': `Use the override for ${rule.url}`,
      onchange: () => { void putRule({ ...rule, enabled: enabled.checked }); } });
    const used = toggle.used.get(rule.id) ?? 0;
    return el('li', { className: rule.enabled ? '' : 'off' }, enabled,
      el('button', { type: 'button', title: `Edit the override for ${rule.url}`, onclick: () => openRule(rule) },
        el('span', { className: `method ${/^[A-Z]+$/.test(rule.method) ? rule.method : ''}` }, rule.method === '*' ? 'ANY' : rule.method),
        el('span', { className: `num ${rule.status >= 400 ? 'bad' : 'ok'}` }, String(rule.status)),
        el('span', { className: 'rule-url' }, rule.url),
        el('span', { className: 'hint' }, used ? `used ${used}×` : '')));
  }));
}

// ---- rule editor ----

function checkBody(): void {
  const isJsonType = /content-type:.*json/i.test(headersInput.value);
  $('#rule-hint').textContent = isJsonType && bodyInput.value.trim() && !isJson(bodyInput.value)
    ? "This isn't valid JSON. It will be sent as it is." : '';
}

function openRule(rule: OverrideRule): void {
  editing = rule;
  const isNew = !rules.some((r) => r.id === rule.id);
  $('#rule-title').textContent = isNew ? 'Override response' : 'Edit override';
  methodInput.value = rule.method;
  urlInput.value = rule.url;
  statusInput.value = String(rule.status);
  bodyInput.value = rule.body;
  headersInput.value = headersToText(rule.headers);
  $('#rule-delete').hidden = isNew;
  $('#rule-save').textContent = isNew && toggle.state === 'off' ? 'Save and turn on' : 'Save';
  $('#rule-error').textContent = '';
  checkBody();
  dialog.showModal();
  bodyInput.focus();
  bodyInput.setSelectionRange(0, 0);
}

async function readBody(entry: Entry): Promise<{ text: string; binary: boolean }> {
  // Entries recorded before Curlish was ready don't have getContent.
  if (!('getContent' in entry)) return { text: entry.response.content.text ?? '', binary: false };
  const [text, encoding] = await new Promise<[string, string]>((resolve) => {
    (entry as chrome.devtools.network.Request).getContent((content, type) => resolve([content ?? '', type]));
  });
  return encoding === 'base64' ? { text: '', binary: true } : { text, binary: false };
}

export async function overrideEntry(entry: Entry): Promise<void> {
  const { text, binary } = await readBody(entry);
  const fresh = ruleFromEntry(entry, isJson(text) ? formatJson(text) : text);
  // Edit the rule that is already there instead of adding a second one.
  openRule(rules.find((r) => r.method === fresh.method && r.url === fresh.url) ?? fresh);
  if (binary) $('#rule-hint').textContent = "The original is a file, such as an image, so it can't be edited as text.";
}

async function saveRule(): Promise<void> {
  if (!editing) return;
  const status = Number(statusInput.value);
  const url = urlInput.value.trim();
  try {
    if (!/^(https?:|\*)/i.test(url)) throw new Error('The URL should start with http://, https:// or *.');
    if (!Number.isInteger(status) || status < 200 || status > 599) throw new Error('The status should be a number from 200 to 599.');
    const isNew = !rules.some((r) => r.id === editing?.id);
    await putRule({
      ...editing, url, status,
      method: methodInput.value.trim().toUpperCase() || '*',
      headers: parseHeaders(headersInput.value),
      body: bodyInput.value,
    });
    dialog.close();
    if (isNew) toggle.set(true);
    toast(isNew ? 'Override saved. Reload the page to see it.' : 'Override saved');
  } catch (error) {
    $('#rule-error').textContent = messageOf(error);
  }
}

export async function startOverrides(overrideSwitch: OverrideSwitch): Promise<void> {
  toggle = overrideSwitch;
  switchInput.addEventListener('change', () => toggle.set(switchInput.checked));
  bodyInput.addEventListener('input', checkBody);
  headersInput.addEventListener('input', checkBody);
  $('#rule-format').addEventListener('click', () => {
    try { bodyInput.value = formatJson(bodyInput.value); } catch (error) { toast(`Not valid JSON: ${messageOf(error)}`); }
  });
  $('#rule-form').addEventListener('submit', (e) => { e.preventDefault(); void saveRule(); });
  $('#rule-cancel').addEventListener('click', () => dialog.close());
  $('#rule-delete').addEventListener('click', async () => {
    if (editing) await deleteRule(editing.id);
    dialog.close();
    toast('Override deleted');
  });
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local' || !changes[RULES_KEY]) return;
    rules = await loadRules();
    renderOverrides();
  });
  rules = await loadRules();
  renderOverrides();
}
