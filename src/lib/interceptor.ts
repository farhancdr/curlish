// Runs in the background script. Uses Chrome's debugger to answer a tab's requests from the override rules.
// A tab is intercepted only while its DevTools holds a port open, so closing DevTools always ends it.
import { messageOf } from './dom.ts';
import { type InterceptorEvent, PORT_PREFIX } from './messages.ts';
import { findRule, loadRules, type OverrideRule, RULES_KEY, toFulfilment, toUrlPattern } from './overrides.ts';

const ports = new Map<number, chrome.runtime.Port>(); // by the tab being intercepted
let rules: OverrideRule[] = [];

const send = (tabId: number, command: string, params?: Record<string, unknown>) => (
  chrome.debugger.sendCommand({ tabId }, command, params));

/** Asks Chrome to pause only requests that a rule might match, so the rest run at full speed. */
async function applyRules(tabId: number): Promise<void> {
  const patterns = rules.filter((r) => r.enabled)
    .map((r) => ({ urlPattern: toUrlPattern(r.url), requestStage: 'Request' }));
  if (patterns.length) await send(tabId, 'Fetch.enable', { patterns });
  else await send(tabId, 'Fetch.disable');
}

async function start(tabId: number, port: chrome.runtime.Port): Promise<void> {
  const tell = (event: InterceptorEvent) => { if (ports.get(tabId) === port) port.postMessage(event); };
  ports.set(tabId, port);
  try {
    rules = await loadRules();
    await chrome.debugger.attach({ tabId }, '1.3');
    if (ports.get(tabId) !== port) { // DevTools was closed meanwhile
      await chrome.debugger.detach({ tabId });
      return;
    }
    await applyRules(tabId);
    tell({ type: 'started' });
  } catch (error) {
    tell({ type: 'stopped', reason: messageOf(error) });
    ports.delete(tabId);
  }
}

async function answer(tabId: number, requestId: string, method: string, url: string): Promise<void> {
  const rule = findRule(rules, method, url);
  if (!rule) {
    await send(tabId, 'Fetch.continueRequest', { requestId });
    return;
  }
  try {
    await send(tabId, 'Fetch.fulfillRequest', { requestId, ...toFulfilment(rule) });
    ports.get(tabId)?.postMessage({ type: 'used', ruleId: rule.id } satisfies InterceptorEvent);
  } catch (error) {
    console.error('Curlish could not override', url, error);
    // Never leave the page waiting.
    await send(tabId, 'Fetch.failRequest', { requestId, errorReason: 'Failed' });
  }
}

/** Call once, while the background script loads. */
export function listenForOverrides(): void {
  chrome.runtime.onConnect.addListener((port) => {
    if (!port.name.startsWith(PORT_PREFIX)) return;
    const tabId = Number(port.name.slice(PORT_PREFIX.length));
    port.onDisconnect.addListener(() => {
      if (ports.get(tabId) !== port) return;
      ports.delete(tabId);
      chrome.debugger.detach({ tabId }).catch(() => {}); // already gone when the tab was closed
    });
    void start(tabId, port);
  });

  chrome.debugger.onEvent.addListener(({ tabId }, event, params) => {
    if (event !== 'Fetch.requestPaused' || tabId === undefined) return;
    const { requestId, request } = params as { requestId: string; request: { method: string; url: string } };
    // Fails only when the page has already dropped the request.
    answer(tabId, requestId, request.method, request.url).catch(() => {});
  });

  // The user pressed Cancel on Chrome's banner, or the tab went away.
  chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
    if (tabId === undefined) return;
    const port = ports.get(tabId);
    ports.delete(tabId);
    port?.postMessage({
      type: 'stopped',
      reason: reason === 'canceled_by_user' ? '' : 'Chrome stopped them.',
    } satisfies InterceptorEvent);
  });

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== 'local' || !changes[RULES_KEY]) return;
    rules = await loadRules();
    await Promise.allSettled([...ports.keys()].map(applyRules));
  });
}
