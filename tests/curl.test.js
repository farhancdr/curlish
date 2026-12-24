import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseCurl, splitCommand, toCurl } from '../src/lib/curl.ts';
import { buildUrl, effectiveHeaders, formatJson, fromHar, textBody } from '../src/lib/request.ts';

const pairs = (rows) => rows.map((r) => [r.key, r.value]);

test('Chrome "Copy as cURL (bash)"', () => {
  const r = parseCurl(`curl 'https://api.site.com/users?page=2&q=a%20b' \\
  -H 'accept: application/json' \\
  -H 'authorization: Bearer abc.def' \\
  -b 'sid=1; theme=dark=er' \\
  -H 'content-type: application/json' \\
  --data-raw $'{"name":"O\\'Neil","x":"\\u0021"}' \\
  --compressed`);
  assert.equal(r.method, 'POST');
  assert.equal(r.base, 'https://api.site.com/users');
  assert.deepEqual(pairs(r.params), [['page', '2'], ['q', 'a b']]);
  assert.deepEqual(pairs(r.cookies), [['sid', '1'], ['theme', 'dark=er']]);
  assert.equal(r.auth.token, 'abc.def');
  assert.equal(r.body.raw, `{"name":"O'Neil","x":"!"}`);
  assert.equal(r.body.rawType, 'json');
  assert.deepEqual(r.warnings, []);
});

test('Chrome "Copy as cURL (cmd)"', () => {
  const r = parseCurl('curl ^"https://a.com/x?a=1^&b=2^" ^\r\n  -H ^"content-type: application/json^" ^\r\n  --data-raw ^"^{^\\^"a^\\^":^\\^"50^%^\\^"^}^"');
  assert.deepEqual(pairs(r.params), [['a', '1'], ['b', '2']]);
  assert.equal(r.body.raw, '{"a":"50%"}');
});

test('splitting agrees with a real shell', () => {
  for (const cmd of [
    `curl "a\\"b\\$c\\\\d" 'x y'z \\' ""`,
    `curl $'\\xc3\\xa9\\t\\'q\\'' a\\ b`,
    `curl \\\n -H 'a: b' # note`,
    `curl 'multi\nline' -s | jq .`,
  ]) {
    const shell = cmd.replace(/\| jq \.$/, '').replace(/^curl/, 'set -- curl');
    const expected = execFileSync('bash', ['-c', `${shell}\nprintf '%s\\0' "$@"`], { encoding: 'utf8' }).split('\0').slice(0, -1);
    assert.deepEqual(splitCommand(cmd), expected, cmd);
  }
});

test('methods and flags', () => {
  assert.equal(parseCurl('curl example.com').base, 'http://example.com');
  assert.equal(parseCurl('$ curl -sSLXDELETE https://a.com').method, 'DELETE');
  assert.equal(parseCurl('curl -I https://a.com').method, 'HEAD');
  assert.equal(parseCurl('curl -o out.txt -m 5 https://a.com').base, 'https://a.com');
  assert.equal(buildUrl(parseCurl('curl -G https://a.com?x=1 -d b=2 --data-urlencode "c=d e"')), 'https://a.com?x=1&b=2&c=d%20e');
  assert.equal(buildUrl(parseCurl('curl https://a.com?x=1&y=2 -s')), 'https://a.com?x=1&y=2');
  assert.match(parseCurl('curl -k https://a.com').warnings[0], /certificate/);
});

test('forms, basic auth and files', () => {
  const form = parseCurl('curl https://a.com -u me:pa:ss -d a=1 -d b=2');
  assert.equal(form.body.mode, 'urlencoded');
  assert.deepEqual(pairs(form.body.fields), [['a', '1'], ['b', '2']]);
  assert.deepEqual([form.auth.username, form.auth.password], ['me', 'pa:ss']);
  const multi = parseCurl('curl https://a.com -F name=joe -F "pic=@/tmp/me.png;type=image/png"');
  assert.equal(multi.body.mode, 'multipart');
  assert.equal(multi.body.fields[1].fileName, 'me.png');
  assert.equal(multi.warnings.length, 1);
});

test('multipart body copied from Chrome', () => {
  const r = parseCurl(`curl 'https://a.com' -H 'content-type: multipart/form-data; boundary=--XX' --data-raw $'----XX\\r\\nContent-Disposition: form-data; name="a"\\r\\n\\r\\n1\\r\\n----XX\\r\\nContent-Disposition: form-data; name="f"; filename="x.png"\\r\\nContent-Type: image/png\\r\\n\\r\\n\\r\\n----XX--\\r\\n'`);
  assert.deepEqual(r.body.fields.map((f) => [f.key, f.value, f.type]), [['a', '1', 'text'], ['f', '', 'file']]);
  assert.equal(r.headers.length, 0);
});

test('JSON without a Content-Type keeps curl behaviour and warns', () => {
  const r = parseCurl(`curl https://a.com -d '{"a":1}'`);
  assert.equal(r.body.mode, 'raw');
  assert.match(r.warnings[0], /Content-Type/);
  assert.equal(effectiveHeaders(r)[0][1], 'application/x-www-form-urlencoded');
});

test('helpful errors', () => {
  assert.throws(() => parseCurl('wget x'), /start with "curl"/);
  assert.throws(() => parseCurl("curl 'https://a.com"), /never closed/);
  assert.throws(() => parseCurl('curl -s'), /No URL/);
});

test('generated cURL parses back to the same request', () => {
  for (const cmd of [
    `curl 'https://a.com/x?a=1,2&flag&b=%2F#top' -X PUT -H 'X-A: it'\\''s' -H 'Empty;' -b 'a=1' -u 'me:é' --json '{"a":"b"}'`,
    `curl https://a.com -F a=1 --form-string 'b=@x' -F c=@f.png`,
    `curl https://a.com -d 'a=1&b=x+y'`,
    `curl -I 'https://a.com/{x}'`,
  ]) {
    const first = parseCurl(cmd);
    assert.deepEqual(parseCurl(toCurl(first)), first, cmd);
  }
});

test('untouched params keep their encoding, edited ones are encoded', () => {
  const r = parseCurl(`curl 'https://a.com?sig=a%2fb,c&q=1'`);
  r.params[1].value = 'x&y';
  delete r.params[1].raw;
  assert.equal(buildUrl(r), 'https://a.com?sig=a%2fb,c&q=x%26y');
  r.params[0].enabled = false;
  assert.equal(buildUrl(r), 'https://a.com?q=x%26y');
});

test('HAR entries', () => {
  const r = fromHar({ request: {
    method: 'POST', url: 'https://a.com/p?x=1',
    headers: [{ name: ':method', value: 'POST' }, { name: 'Content-Length', value: '3' }, { name: 'content-type', value: 'application/x-www-form-urlencoded' }],
    cookies: [{ name: 's', value: '1' }],
    postData: { mimeType: 'application/x-www-form-urlencoded', text: 'a=1' },
  } });
  assert.equal(textBody(r), 'a=1');
  assert.deepEqual(effectiveHeaders(r).map(([n]) => n), ['content-type', 'Cookie']);
});

test('formatJson keeps big numbers exact', () => {
  assert.equal(formatJson('{"id":12345678901234567890,"a":[],"b":[1,{"c":"x,{y}"}]}'),
    '{\n  "id": 12345678901234567890,\n  "a": [],\n  "b": [\n    1,\n    {\n      "c": "x,{y}"\n    }\n  ]\n}');
  assert.throws(() => formatJson('{a}'));
});
