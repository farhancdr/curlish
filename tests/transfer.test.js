import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCurl } from '../src/lib/curl.ts';
import { readHeaders, toResponse } from '../src/lib/recorded.ts';
import { buildUrl } from '../src/lib/request.ts';
import { fromFile, onlyNew, toFile, withoutLogin } from '../src/lib/transfer.ts';

const saved = (name, curl, folder = '') => ({ id: name, name, folder, request: parseCurl(curl) });
const full = saved('Order', `curl 'https://me:pw@a.com/x?page=2&access_token=T0P' -H 'authorization: Bearer T0P' -H 'x-csrf-token: T0P' -H 'x-client: web'
  -b 'sid=T0P; theme=T0P' -H 'content-type: application/json' --data-raw '{"user":"ada","author":"x","password":"T0P \\" T0P","pin":1234,"n":12345678901234567890}'`, 'Shop');

test('exports without logins unless asked', () => {
  const text = toFile([full], false);
  assert.doesNotMatch(text, /T0P|me:pw|1234,/);
  const [{ request, folder }] = fromFile(text);
  assert.equal(folder, 'Shop');
  assert.equal(buildUrl(request), 'https://a.com/x?page=2&access_token=');
  assert.deepEqual(request.cookies.map((c) => c.key), ['sid', 'theme']);
  assert.equal(request.auth.type, 'bearer');
  assert.equal(request.headers.find((h) => h.key === 'x-client').value, 'web');
  assert.equal(request.body.raw, '{"user":"ada","author":"x","password":"","pin":"","n":12345678901234567890}');
  const form = withoutLogin(parseCurl(`curl https://a.com -d 'user=ada&password=T0P'`));
  assert.deepEqual(form.body.fields.map((f) => [f.key, f.value]), [['user', 'ada'], ['password', '']]);
  assert.match(full.request.auth.token, /T0P/); // the original is untouched
});

test('a full export comes back identical', () => {
  const [entry] = fromFile(toFile([full], true));
  assert.deepEqual({ ...entry.request, warnings: [] }, JSON.parse(JSON.stringify({ ...full.request, warnings: [] })));
});

test('imports only what is new', () => {
  const other = saved('Other', 'curl https://a.com/other');
  assert.deepEqual(onlyNew(fromFile(toFile([full, other], true)), [full]).map((e) => e.name), ['Other']);
  assert.equal(onlyNew(fromFile(toFile([full], false)), [full]).length, 0);
  const changed = saved('Order', 'curl https://a.com/changed', 'Shop');
  assert.equal(onlyNew(fromFile(toFile([changed, changed], true)), [full]).length, 1);
});

test('refuses other files and repairs odd values', () => {
  assert.throws(() => fromFile('nope'), /valid JSON/);
  assert.throws(() => fromFile('{"item":[]}'), /exported from Curlish/);
  assert.throws(() => fromFile('{"format":"curlish-requests","version":2}'), /newer version/);
  assert.throws(() => fromFile('{"format":"curlish-requests","version":1,"requests":[{}]}'), /no URL/);
  const [entry] = fromFile(JSON.stringify({ format: 'curlish-requests', version: 1, requests: [{ name: 5, request: {
    method: 'post', base: 'https://a.com', params: 'x', headers: [null, { key: 'a', value: 1 }], auth: { type: 'evil' }, body: { mode: 'raw', rawType: '__proto__' }, extra: 1 } }] }));
  assert.equal(entry.name, 'https://a.com');
  assert.equal(entry.request.method, 'POST');
  assert.equal(entry.request.auth.type, 'none');
  assert.equal(entry.request.body.rawType, 'text');
  assert.equal(entry.request.headers.length, 2);
  assert.ok(!('extra' in entry.request));
});

test('a recorded response looks like one from fetch', () => {
  assert.deepEqual(readHeaders([{ name: ':status', value: '200' }, { name: 'X-B', value: '1' }, { name: 'x-b', value: '2' }, { name: 'Set-Cookie', value: 's' }, { name: 'A', value: '1\n2' }]),
    [['a', '1, 2'], ['x-b', '1, 2']]);
  const res = toResponse({ status: 200, statusText: '', headers: [], type: 'text/plain; charset=latin1', content: 'é', encoding: '', ms: 1 });
  assert.equal(new TextDecoder(/charset=(.*)/.exec(res.type)[1]).decode(res.bytes), 'é');
});
