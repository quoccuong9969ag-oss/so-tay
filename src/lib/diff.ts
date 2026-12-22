export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

/** Quá cỡ này thì không so từng dòng nữa, để máy yếu không bị treo. */
const MAX_CELLS = 4_000_000;

const split = (s: string) => (s === '' ? [] : s.split('\n'));

/** So hai đoạn chữ theo dòng (dãy con chung dài nhất). Ở mỗi chỗ khác, dòng cũ đứng trước. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  const room = Math.min(a.length, b.length) - start;
  while (end < room && a.at(-1 - end) === b.at(-1 - end)) end++;

  const as = (type: DiffLine['type']) => (text: string) => ({ type, text });
  return [
    ...a.slice(0, start).map(as('same')),
    ...diffMiddle(a.slice(start, a.length - end), b.slice(start, b.length - end)),
    ...a.slice(a.length - end).map(as('same')),
  ];
}

function diffMiddle(a: string[], b: string[]): DiffLine[] {
  const width = b.length + 1;
  const tooBig = a.length * b.length > MAX_CELLS;
  // common[i * width + j]: số dòng chung nhiều nhất giữa a từ dòng i và b từ dòng j.
  const common = new Uint32Array(tooBig ? 0 : (a.length + 1) * width);
  if (!tooBig) {
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        common[i * width + j] =
          a[i] === b[j]
            ? common[(i + 1) * width + j + 1]! + 1
            : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (!tooBig && i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ type: 'same', text: a[i++]! });
      j++;
    } else if (
      i < a.length &&
      (tooBig || j === b.length || common[(i + 1) * width + j]! >= common[i * width + j + 1]!)
    ) {
      out.push({ type: 'del', text: a[i++]! });
    } else {
      out.push({ type: 'add', text: b[j++]! });
    }
  }
  return out;
}
