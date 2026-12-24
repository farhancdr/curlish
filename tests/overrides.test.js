import test from 'node:test';
import assert from 'node:assert/strict';
import { findRule, headersToText, matches, parseHeaders, ruleFromEntry, toFulfilment, toUrlPattern } from '../src/lib/overrides.ts';

const rule = (over) => ({ id: '1', enabled: true, method: 'GET', url: 'https://a.com/x?q=1', status: 200, headers: [], body: '', ...over });

test('matches the exact URL and method, with * as a wildcard', () => {
  assert.ok(matches(rule(), 'get', 'https://a.com/x?q=1#top'));
  assert.ok(!matches(rule(), 'POST', 'https://a.com/x?q=1'));
  assert.ok(!matches(rule(), 'GET', 'https://a.com/xxq=1'), '? is not a wildcard');
  assert.ok(!matches(rule(), 'GET', 'https://aXcom/x?q=1'), '. is not a wildcard');
  assert.ok(matches(rule({ method: '*', url: 'https://a.com/users/*/posts*' }), 'PUT', 'https://a.com/users/7/posts?page=2'));
  assert.equal(toUrlPattern('https://a.com/x?q=*#top'), 'https://a.com/x\\?q=*');
});

test('skips disabled rules and lets the first match win', () => {
  const rules = [rule({ id: 'off', enabled: false }), rule({ id: 'new', url: '*' }), rule({ id: 'old' })];
  assert.equal(findRule(rules, 'GET', 'https://a.com/x?q=1').id, 'new');
  assert.equal(findRule(rules, 'POST', 'https://a.com/x?q=1'), undefined);
});

test('a new rule drops headers that no longer fit and allows the page to read it', () => {
  const headers = [['content-encoding', 'gzip'], ['Set-Cookie', 'sid=old'], ['X-A', '1']].map(([name, value]) => ({ name, value }));
  const made = ruleFromEntry({
    request: { method: 'GET', url: 'https://api.com/x#y', headers: [{ name: 'Origin', value: 'https://a.com' }] },
    response: { status: 0, headers },
  }, '{}');
  assert.equal(made.url, 'https://api.com/x');
  assert.equal(made.status, 200);
  assert.deepEqual(made.headers, [['X-A', '1'], ['content-type', 'application/json'],
    ['access-control-allow-origin', 'https://a.com'], ['access-control-allow-credentials', 'true']]);
});

test('answers in UTF-8 and without a body where none is allowed', () => {
  const sent = toFulfilment(rule({ body: 'é', headers: [['Content-Type', 'text/plain; charset=latin1'], ['Content-Length', '9']] }));
  assert.equal(Buffer.from(sent.body, 'base64').toString(), 'é');
  assert.deepEqual(sent.responseHeaders, [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }]);
  assert.equal(toFulfilment(rule({ status: 204, body: 'x' })).body, '');
});

test('headers survive editing as text', () => {
  const headers = [['a', '1'], ['link', '<https://a.com>; rel="x"'], ['empty', '']];
  assert.deepEqual(parseHeaders(headersToText(headers)), headers);
  assert.throws(() => parseHeaders('no colon'), /Name: value/);
});
