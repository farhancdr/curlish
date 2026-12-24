import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeJwt, relativeTime } from '../src/lib/jwt.ts';

const part = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const jwt = (payload) => `${part({ alg: 'HS256' })}.${part(payload)}.sig`;

test('reads a token', () => {
  const token = decodeJwt(` ${jwt('{"name":"Zoë 🎉","id":12345678901234567890,"exp":1700000000}')} `);
  assert.match(token.payload, /"name": "Zoë 🎉",\n {2}"id": 12345678901234567890/);
  assert.match(token.header, /HS256/);
  assert.equal(token.expires.toISOString(), '2023-11-14T22:13:20.000Z');
});

test('copes with tokens that are not JWTs or have no usable expiry', () => {
  for (const text of ['', 'abc', 'a.b.c', 'a.b', `${part({})}.${part('nope')}.x`, `${part({})}.${part('null')}.x`]) assert.equal(decodeJwt(text), null, text);
  assert.equal(decodeJwt(jwt({ a: 1 })).expires, null);
  assert.equal(decodeJwt(jwt({ exp: 'soon' })).expires, null);
  assert.equal(decodeJwt(jwt({ exp: 1e300 })).expires, null);
});

test('describes times', () => {
  const at = (seconds) => relativeTime(new Date(seconds * 1000), 0);
  assert.equal(at(-725), '12 minutes ago');
  assert.equal(at(3 * 3600 + 5), 'in 3 hours');
  assert.equal(at(-1), '1 second ago');
});
