import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { toFetch, toPowerShell, toPython } from '../src/lib/code.ts';
import { parseCurl } from '../src/lib/curl.ts';
import { textBody } from '../src/lib/request.ts';

const TRICKY = [
  '{"id":1,"name":"O\'Neil"}', '{"big":12345678901234567890}', '{"__proto__":{"a":1}}', '{"a":1.0}', '{ "a" : "x\\ny" }',
  'line 1\nline "2"\r\n\\ """ end"', '""', '"\n"', 'a\\\n""""', '\ttab\u0001 é 🎉 \u2028 ${x} `y` $z ’', '{"a":[],"b":{}}',
];
const request = (body) => Object.assign(parseCurl(`curl 'https://a.com/x?q=it%27s' -X PUT -H 'X-A: say "hi" \\' -H 'x-dup: 1' -H 'X-Dup: 2' -H 'content-type: text/plain' -b 'sid=1; b=2'`),
  { body: { mode: 'raw', rawType: 'json', raw: body, fields: [] } });

test('JavaScript runs and sends the same request', async () => {
  const run = async (req) => {
    let sent;
    const AsyncFunction = (async () => {}).constructor;
    await new AsyncFunction('fetch', 'console', toFetch(req))(async (url, options) => { sent = { url, ...options }; return { text: async () => '' }; }, { log() {} });
    return sent;
  };
  for (const body of TRICKY) {
    const sent = await run(request(body));
    if (sent.body !== body) assert.deepEqual(JSON.parse(sent.body), JSON.parse(body)); // only the spacing may change
    assert.equal(sent.url, 'https://a.com/x?q=it%27s');
    assert.equal(sent.method, 'PUT');
    assert.deepEqual(sent.headers, { 'X-A': 'say "hi" \\', 'x-dup': '1, 2', 'content-type': 'text/plain', Cookie: 'sid=1; b=2' });
  }
  assert.equal((await run(request('{"big":12345678901234567890}'))).body, '{"big":12345678901234567890}');
  assert.match(toFetch(request('x')), /^\/\/ Web pages can't set these headers, but Node\.js can: Cookie\n/);
  const get = await run(parseCurl('curl https://a.com'));
  assert.deepEqual(get, { url: 'https://a.com', method: 'GET' });
});

test('Python runs and sends the same request', { skip: spawnSync('python3', ['-V']).status !== 0 && 'needs python3' }, () => {
  // A stand-in for the requests package that prints what it was called with.
  const stub = `import sys, types, json, builtins
def request(method, url, headers=None, data=None, files=None):
    print(json.dumps([method, url, headers, data.decode() if data else None, files]))
    return types.SimpleNamespace(status_code=200, text="")
sys.modules["requests"] = types.SimpleNamespace(request=request)
builtins.open = lambda name, mode: "contents of " + name
for code in json.load(sys.stdin): exec(compile(code, "generated", "exec"))
`;
  const form = parseCurl(`curl https://a.com/up -F 'note=a "b"' -F 'photo=@my pic.png'`);
  const codes = [...TRICKY.map((b) => toPython(request(b))), toPython(form)];
  const { stdout, stderr } = spawnSync('python3', ['-I', '-c', stub], { input: JSON.stringify(codes), encoding: 'utf8' });
  assert.equal(stderr, '');
  const calls = stdout.split('\n').filter((l) => l.startsWith('["')).map((l) => JSON.parse(l));
  TRICKY.forEach((body, i) => {
    assert.deepEqual(calls[i], ['PUT', 'https://a.com/x?q=it%27s',
      { 'X-A': 'say "hi" \\', 'x-dup': '1, 2', 'content-type': 'text/plain', Cookie: 'sid=1; b=2' }, body, null]);
  });
  assert.deepEqual(calls.at(-1), ['POST', 'https://a.com/up', null, null,
    [['note', [null, 'a "b"']], ['photo', ['my pic.png', 'contents of my pic.png']]]]);
});

test('PowerShell quotes values and uses its own options', () => {
  const code = toPowerShell(parseCurl(`curl https://a.com/x -X PURGE -H 'User-Agent: me' -H 'x-a: it’s $x' -H 'content-type: text/plain' -b 'sid=1' --data-raw "it's"`));
  assert.match(code, /System\.Net\.Cookie\('sid', '1', '\/', 'a\.com'\)/);
  assert.match(code, /\n {2}'x-a' = 'it’’s \$x'\n}/);
  assert.match(code, /-CustomMethod 'PURGE' `\n/);
  assert.match(code, /-UserAgent 'me'/);
  assert.match(code, /-ContentType 'text\/plain'/);
  assert.match(code, /GetBytes\('it''s'\)/);
  assert.doesNotMatch(code, /Cookie' =|user-agent' =/i);
  assert.match(toPowerShell(parseCurl(`curl https://a.com -F a=1 -F a=2 -F f=@x.png`)), /'a' = @\('1', '2'\)\n {2}'f' = \(Get-Item 'x\.png'\)/);
});

test('JavaScript works in Node against a real server', async () => {
  const seen = [];
  const server = http.createServer(async (q, s) => {
    let body = '';
    for await (const chunk of q) body += chunk;
    seen.push({ method: q.method, url: q.url, cookie: q.headers.cookie, body });
    s.end('ok');
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const req = parseCurl(`curl 'http://127.0.0.1:${server.address().port}/a?b=1' -b 'sid=1' -H 'content-type: application/json' -d '{"a":[1,2]}'`);
  const AsyncFunction = (async () => {}).constructor;
  await new AsyncFunction('console', toFetch(req))({ log() {} });
  server.closeAllConnections();
  server.close();
  assert.deepEqual(seen, [{ method: 'POST', url: '/a?b=1', cookie: 'sid=1', body: textBody(req) }]);
});
