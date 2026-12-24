import test from 'node:test';
import assert from 'node:assert/strict';
import { requestForUrl } from '../src/lib/open.ts';

const entry = (method, url, text) => ({ request: { method, url, headers: [], postData: text && { text } } });

test('finds the latest request for a URL and says when it is ambiguous', () => {
  const entries = [entry('GET', 'https://a.com/x'), entry('POST', 'https://a.com/x', '{"a":1}'), entry('GET', 'https://a.com/y')];
  const { request: found, entry: used } = requestForUrl('https://a.com/x#top', entries);
  assert.equal(used, entries[1]);
  assert.equal(found.method, 'POST');
  assert.match(found.warnings[0], /^2 different/);
  assert.deepEqual(requestForUrl('https://a.com/y', entries).request.warnings, []);
});

test('falls back to the URL alone', () => {
  const { request: found } = requestForUrl('https://a.com/z?q=1', []);
  assert.equal(found.params[0].value, '1');
  assert.match(found.warnings[0], /only the URL/);
});
