import type { LoginHeaders } from './login.ts';
import type { RecordedResponse } from './recorded.ts';
import type { ApiRequest } from './request.ts';

/** The name of the port that keeps overrides on is this plus the tab's id. */
export const PORT_PREFIX = 'overrides:';

/** What DevTools passes to a new editor tab. */
export interface Handover {
  request: ApiRequest;
  original?: RecordedResponse;
}

/** Everything the extension's pages send each other through chrome.runtime. */
export type Message =
  | ({ type: 'open-request' } & Handover)
  | { type: 'find-login'; id: string; origin: string }
  | { type: 'login-found'; id: string; tabId: number; headers: LoginHeaders };

/** What the background script tells DevTools about overrides in its tab. */
export type InterceptorEvent =
  | { type: 'started' }
  | { type: 'stopped'; reason: string }
  | { type: 'used'; ruleId: string };

export type OpenReply = { ok: true } | { ok: false; error: string };

export const sendMessage = <Reply = void>(message: Message) => chrome.runtime.sendMessage<Message, Reply>(message);
