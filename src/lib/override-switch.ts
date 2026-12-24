// The on/off state of overrides for one tab. Lives in the DevTools page, so it ends when DevTools closes.
import { messageOf } from './dom.ts';
import { type InterceptorEvent, PORT_PREFIX } from './messages.ts';

export interface OverrideSwitch {
  state: 'off' | 'starting' | 'on';
  /** Why overrides stopped or didn't start, or ''. */
  problem: string;
  /** How often each rule has answered a request, by rule id. */
  used: Map<string, number>;
  set(on: boolean): void;
}

export function createOverrideSwitch(tabId: number, onChange: () => void): OverrideSwitch {
  let port: chrome.runtime.Port | null = null;

  const stop = (problem: string) => {
    const old = port;
    port = null;
    old?.disconnect();
    self.state = 'off';
    self.problem = problem;
    onChange();
  };

  const self: OverrideSwitch = {
    state: 'off',
    problem: '',
    used: new Map(),
    set(on) {
      if (!on) { stop(''); return; }
      if (port) return;
      try {
        const opened = chrome.runtime.connect({ name: `${PORT_PREFIX}${tabId}` });
        port = opened;
        opened.onMessage.addListener((event: InterceptorEvent) => {
          if (port !== opened) return;
          if (event.type === 'stopped') { stop(event.reason); return; }
          if (event.type === 'started') self.state = 'on';
          if (event.type === 'used') self.used.set(event.ruleId, (self.used.get(event.ruleId) ?? 0) + 1);
          onChange();
        });
        opened.onDisconnect.addListener(() => { if (port === opened) stop('Chrome stopped them.'); });
        self.state = 'starting';
        self.problem = '';
        onChange();
      } catch (error) {
        stop(messageOf(error)); // the extension was reloaded while DevTools was open
      }
    },
  };
  return self;
}
