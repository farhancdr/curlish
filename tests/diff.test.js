import test from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, foldSame } from '../src/lib/diff.ts';

const show = (lines) => lines.map((l) => ({ same: ' ', removed: '-', added: '+' })[l.kind] + l.text).join('');
const diff = (a, b) => show(diffLines([...a], [...b]));

test('marks changed lines', () => {
  assert.equal(diff('abc', 'abc'), ' a b c');
  assert.equal(diff('abc', 'axc'), ' a-b+x c');
  assert.equal(diff('', 'ab'), '+a+b');
  assert.equal(diff('ab', ''), '-a-b');
  assert.equal(diff('', ''), '');
});

test('is correct and as short as possible for random input', () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const word = () => Array.from({ length: random(12) }, () => 'abcd'[random(4)]);
  const common = (a, b) => { // length of the longest common subsequence
    const t = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
    }
    return t[a.length][b.length];
  };
  for (let i = 0; i < 3000; i++) {
    const [a, b] = [word(), word()];
    const lines = diffLines(a, b);
    const side = (hide) => lines.filter((l) => l.kind !== hide).map((l) => l.text);
    assert.deepEqual(side('added'), a);
    assert.deepEqual(side('removed'), b);
    assert.equal(lines.filter((l) => l.kind === 'same').length, common(a, b), `${a} / ${b}`);
  }
});

test('gives up on texts with little in common, but still shows both', () => {
  const lines = (name) => Array.from({ length: 4000 }, (_, i) => `${name}${i}`);
  const result = diffLines(lines('a'), lines('b'));
  assert.equal(result.filter((l) => l.kind === 'removed').length, 4000);
  assert.equal(result.filter((l) => l.kind === 'added').length, 4000);
});

test('hides long unchanged parts', () => {
  const lines = diffLines([...'0123456789'], [...'01234x6789']);
  assert.deepEqual(foldSame(lines, 2).map((p) => [p.hidden, show(p.lines)]),
    [[true, ' 0 1 2'], [false, ' 3 4-5+x 6 7'], [true, ' 8 9']]);
  assert.deepEqual(foldSame(lines, 4).map((p) => p.hidden), [false]); // one line is not worth hiding
});
