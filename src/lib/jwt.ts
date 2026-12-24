// Reads what is inside a JWT. The signature isn't checked, which needs the server's key. Pure, tested.
import { formatJson } from './request.ts';

export interface Jwt {
  /** Formatted JSON. */
  header: string;
  payload: string;
  /** When it stops working, if it says so. */
  expires: Date | null;
}

function decodePart(part: string): string {
  const bytes = Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Null when the text isn't a JWT. */
export function decodeJwt(token: string): Jwt | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const [header, payload] = parts.slice(0, 2).map(decodePart);
    const claims: unknown = JSON.parse(payload);
    if (!claims || typeof claims !== 'object') return null;
    const exp = 'exp' in claims && typeof claims.exp === 'number' ? new Date(claims.exp * 1000) : null;
    return {
      header: formatJson(header),
      payload: formatJson(payload),
      expires: exp && !Number.isNaN(exp.getTime()) ? exp : null,
    };
  } catch {
    return null;
  }
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000], ['month', 2_592_000], ['day', 86_400], ['hour', 3600], ['minute', 60], ['second', 1],
];

/** "12 minutes ago" or "in 3 hours". */
export function relativeTime(date: Date, now = Date.now()): string {
  const seconds = Math.round((date.getTime() - now) / 1000);
  const [unit, size] = UNITS.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1];
  return new Intl.RelativeTimeFormat('en').format(Math.trunc(seconds / size), unit);
}
