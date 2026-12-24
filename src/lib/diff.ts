// Line-by-line comparison of two texts. Pure, tested.

export interface DiffLine {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

const MAX_CHANGES = 1000; // beyond this the texts have little in common, and searching gets slow

export function diffLines(before: string[], after: string[]): DiffLine[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start
    && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;

  const line = (kind: DiffLine['kind']) => (text: string): DiffLine => ({ kind, text });
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  return [
    ...before.slice(0, start).map(line('same')),
    ...(shortestEdit(a, b) ?? [...a.map(line('removed')), ...b.map(line('added'))]),
    ...before.slice(before.length - end).map(line('same')),
  ];
}

// Myers' algorithm: `reach` holds, for each diagonal (x - y), how far into `a` we can get with d changes.
function shortestEdit(a: string[], b: string[]): DiffLine[] | null {
  const reach = new Map<number, number>([[1, 0]]);
  const steps: Map<number, number>[] = [];
  const goesDown = (from: Map<number, number>, k: number, d: number) => (
    k === -d || (k !== d && (from.get(k - 1) ?? 0) < (from.get(k + 1) ?? 0)));

  for (let d = 0; d <= Math.min(a.length + b.length, MAX_CHANGES); d++) {
    // Only the diagonals the previous step wrote are needed to walk back.
    steps.push(new Map(Array.from({ length: d + 2 }, (_, i) => {
      const k = 2 * i - d - 1;
      return [k, reach.get(k) ?? 0];
    })));
    for (let k = -d; k <= d; k += 2) {
      let x = goesDown(reach, k, d) ? reach.get(k + 1) ?? 0 : (reach.get(k - 1) ?? 0) + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      reach.set(k, x);
      if (x >= a.length && x - k >= b.length) return walkBack(a, b, steps, goesDown);
    }
  }
  return null;
}

function walkBack(
  a: string[], b: string[], steps: Map<number, number>[],
  goesDown: (from: Map<number, number>, k: number, d: number) => boolean,
): DiffLine[] {
  const lines: DiffLine[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = steps.length - 1; d > 0; d--) {
    const from = steps[d];
    const k = x - y;
    const down = goesDown(from, k, d);
    const previousK = down ? k + 1 : k - 1;
    const previousX = from.get(previousK) ?? 0;
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY && x > 0 && y > 0 && a[x - 1] === b[y - 1]) {
      lines.push({ kind: 'same', text: a[x - 1] });
      x--; y--;
    }
    lines.push(down ? { kind: 'added', text: b[previousY] } : { kind: 'removed', text: a[previousX] });
    x = previousX;
    y = previousY;
  }
  while (x > 0) { lines.push({ kind: 'same', text: a[x - 1] }); x--; }
  return lines.reverse();
}

/** Splits a comparison into parts to show, and long unchanged parts to hide behind a button. */
export function foldSame(lines: DiffLine[], context = 3): { hidden: boolean; lines: DiffLine[] }[] {
  const near = new Uint8Array(lines.length);
  lines.forEach((line, i) => {
    if (line.kind !== 'same') near.fill(1, Math.max(0, i - context), i + context + 1);
  });
  const parts: { hidden: boolean; lines: DiffLine[] }[] = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (j < lines.length && near[j] === near[i]) j++;
    const hidden = !near[i] && j - i > 1; // hiding a single line would save nothing
    const part = lines.slice(i, j);
    const last = parts.at(-1);
    if (last && !last.hidden && !hidden) last.lines.push(...part);
    else parts.push({ hidden, lines: part });
    i = j;
  }
  return parts;
}
