import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCurl } from '../src/lib/curl.ts';
import { applyLogin, latestLoginHeaders } from '../src/lib/login.ts';
import { fingerprint } from '../src/lib/history.ts';
import { groupByFolder } from '../src/lib/saved.ts';

const entry = (url, second, headers, status = 200) => ({
  startedDateTime: new Date(second * 1000).toISOString(), response: { status },
  request: { url, headers: Object.entries(headers).map(([name, value]) => ({ name, value })) },
});

test('finds the newest login headers for the same origin only', () => {
  const found = latestLoginHeaders([
    entry('https://a.com/2', 2, { Authorization: 'Bearer new', Accept: '*/*' }),
    entry('https://a.com/1', 1, { authorization: 'Bearer old', 'X-CSRF-Token': 'c' }),
    entry('https://a.com/3', 3, { authorization: 'Bearer rejected' }, 401),
    entry('https://evil.com/', 4, { authorization: 'Bearer other' }),
    entry('http://a.com/', 5, { authorization: 'Bearer insecure' }),
  ], 'https://a.com');
  assert.deepEqual(Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.value])),
    { authorization: 'Bearer new', 'x-csrf-token': 'c' });
});

test('updates cookies and tokens, keeping what the user chose', () => {
  const req = parseCurl(`curl https://a.com -H 'authorization: Bearer old' -H 'x-csrf-token: old' -H 'x-a: 1' -b 'sid=old; mine=1; off=old'`);
  req.cookies[2].enabled = false;
  const headers = { authorization: { value: 'Bearer new' }, 'x-csrf-token': { value: 'new' }, 'x-api-key': { value: 'k' } };
  const cookies = [{ name: 'sid', value: 'new' }, { name: 'sid', value: 'other path' }, { name: 'extra', value: '2' }, { name: 'off', value: 'new' }];
  assert.deepEqual(applyLogin(req, cookies, headers), { found: 5, cookies: 3, headers: ['Authorization', 'x-csrf-token'] });
  assert.deepEqual(req.cookies.map((c) => [c.key, c.value, c.enabled]),
    [['sid', 'new', true], ['mine', '1', true], ['off', 'new', false], ['extra', '2', true]]);
  assert.equal(req.auth.token, 'new');
  assert.deepEqual(req.headers.map((h) => [h.key, h.value]), [['x-csrf-token', 'new'], ['x-a', '1']]);
  const again = applyLogin(req, cookies, headers);
  assert.deepEqual([again.cookies, again.headers], [0, []]);
});

test('token schemes other than Bearer and Basic stay a header', () => {
  const req = parseCurl(`curl https://a.com -H 'authorization: Bearer old'`);
  const headers = { authorization: { value: 'Token abc' } };
  applyLogin(req, [], headers);
  assert.equal(req.auth.type, 'none');
  assert.deepEqual(req.headers.map((h) => [h.key, h.value]), [['Authorization', 'Token abc']]);
  assert.deepEqual(applyLogin(req, [], headers).headers, []);
});

test('comparing ignores key order and warnings', () => {
  const req = parseCurl('curl https://a.com?x=1');
  const stored = Object.fromEntries(Object.entries(req).reverse());
  assert.equal(fingerprint(stored), fingerprint({ ...req, warnings: ['hi'] }));
  req.params[0].enabled = false;
  assert.notEqual(fingerprint(stored), fingerprint({ ...req, method: 'PUT' }));
});

test('folders are sorted, loose requests first', () => {
  const e = (name, folder) => ({ name, folder });
  assert.deepEqual(groupByFolder([e('b', 'Shop'), e('z', ''), e('a', 'Shop'), e('c', 'Admin')])
    .map(([f, list]) => [f, list.map((x) => x.name)]), [['', ['z']], ['Admin', ['c']], ['Shop', ['a', 'b']]]);
});
