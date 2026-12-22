import { useState } from 'react';
import { type DiffLine, diffLines } from '../../lib/diff';

/** Số dòng không đổi giữ lại quanh mỗi chỗ khác. */
const CONTEXT = 1;
const SIGN = { same: ' ', add: '+', del: '−' };
const NAME = { same: '', add: 'Có thêm ở bản hiện tại: ', del: 'Chỉ có ở bản này: ' };

interface Props {
  before: string;
  after: string;
}

/** Các chỗ khác nhau giữa bản cũ và bản hiện tại. Dòng chỉ có ở bản cũ thì chép lại được. */
export function DiffView({ before, after }: Props) {
  const [copied, setCopied] = useState<number | null>(null);
  const lines = diffLines(before, after);
  if (lines.every((l) => l.type === 'same')) {
    return <p className="muted">Chữ không đổi, chỉ khác màu, nhãn, ghim hoặc nơi cất.</p>;
  }

  const nearChange = (i: number) =>
    lines.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((l) => l.type !== 'same');

  async function copy(line: DiffLine, i: number) {
    await navigator.clipboard.writeText(line.text.replace(/^[☐☑] /, ''));
    setCopied(i);
  }

  return (
    <ul className="diff">
      {lines.map((line, i) => {
        if (!nearChange(i)) {
          // Cả đoạn không đổi thu lại thành một dấu.
          return i === 0 || nearChange(i - 1) ? (
            <li key={i} className="muted">
              ⋯
            </li>
          ) : null;
        }
        return (
          <li key={i} className={line.type}>
            <span aria-hidden="true">{SIGN[line.type]}</span>
            <span className="grow">
              <span className="sr-only">{NAME[line.type]}</span>
              {line.text}
            </span>
            {line.type === 'del' && line.text.trim() !== '' && (
              <button
                type="button"
                className="quiet"
                aria-label={copied === i ? undefined : `Chép dòng: ${line.text}`}
                onClick={() => void copy(line, i)}
              >
                {copied === i ? 'Đã chép' : 'Chép'}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
