import type { LoginHeaders } from './login.ts';
import type { ApiRequest } from './request.ts';

/** Everything the extension's pages send each other through chrome.runtime. */
export type Message =
  | { type: 'open-request'; request: ApiRequest }
  | { type: 'find-login'; id: string; origin: string }
  | { type: 'login-found'; id: string; tabId: number; headers: LoginHeaders };

export type OpenReply = { ok: true } | { ok: false; error: string };

export const sendMessage = <Reply = void>(message: Message) => chrome.runtime.sendMessage<Message, Reply>(message);
