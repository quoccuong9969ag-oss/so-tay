import { useLiveQuery } from 'dexie-react-hooks';
import { type ChangeEvent, useRef, useState } from 'react';
import { useSession } from '../../app/sessionContext';
import { showUndo } from '../../app/Toast';
import type { Category, Kind, Transaction } from '../../data/types';
import { addMonths, monthOf, todayLocal } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { formatVnd, parseVnd } from '../../lib/money';
import { HistoryPanel } from '../history/HistoryPanel';
import { CategoryIcon } from './CategoryIcon';
import { describeChanges } from './describe';

const KINDS: [Kind, string][] = [
  ['expense', 'Chi'],
  ['income', 'Thu'],
];
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+$)/g, '.');

/** Tự thêm dấu chấm khi gõ số trơn. Không đụng tới "45k", "1,5tr" hay lúc con trỏ ở giữa. */
function tidyAmount(value: string, previous: string, atEnd: boolean): string {
  if (!atEnd || !/^[\d.]*$/.test(value)) return value;
  const digits = value.replace(/\./g, '');
  // "1.5" có thể là đầu của "1.5tr", nên chỉ chấm lại khi đã đủ dài hoặc đang xóa bớt.
  return digits.length > 3 || value.length < previous.length ? group(digits) : value;
}

interface Props {
  /** null: khoản mới. */
  initial: Transaction | null;
  /** Ngày điền sẵn cho khoản mới; bỏ trống là hôm nay. */
  date?: string;
  categories: Category[];
  onClose: () => void;
  /** Đã lưu một khoản vào tháng này. */
  onSaved: (month: string) => void;
}

export function TransactionForm({ initial, date, categories, onClose, onSaved }: Props) {
  const { repo, cache } = useSession();
  const [id] = useState(() => initial?.id ?? newId());
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'expense');
  const [amountText, setAmountText] = useState(initial ? group(String(initial.amount)) : '');
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? '');
  const [day, setDay] = useState(initial?.occurred_on ?? date ?? todayLocal());
  const [note, setNote] = useState(initial?.note ?? '');
  const [error, setError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const saving = useRef(false);
  const amountInput = useRef<HTMLInputElement>(null);

  // Danh mục dùng nhiều trong tháng này và tháng trước thì đứng trước.
  const usage = useLiveQuery(async () => {
    const month = monthOf(todayLocal());
    const months = await Promise.all([month, addMonths(month, -1)].map((m) => cache.monthSummary(m)));
    const counts = new Map<string, number>();
    for (const c of months.flatMap((m) => m.categories)) {
      counts.set(c.category_id, (counts.get(c.category_id) ?? 0) + c.count);
    }
    return counts;
  }, [cache]);
  const used = (c: Category) => usage?.get(c.id) ?? 0;
  const choices = categories
    .filter((c) => c.kind === kind && (c.deleted_at === null || c.id === initial?.category_id))
    .sort((a, b) => used(b) - used(a));
  const chosen = choices.some((c) => c.id === categoryId) ? categoryId : '';
  const amount = parseVnd(amountText);

  /** Chạy một việc ghi dữ liệu, chặn bấm hai lần. */
  async function run(job: () => Promise<void>) {
    if (saving.current) return;
    saving.current = true;
    try {
      await job();
    } catch (e) {
      setError(`Chưa lưu được: ${e instanceof Error ? e.message : 'lỗi không rõ'}`);
    }
    saving.current = false;
  }

  function save() {
    if (amount === null) return setError('Hãy nhập số tiền, ví dụ 45k hoặc 1tr2.');
    if (!chosen) return setError('Hãy chọn danh mục.');
    if (!day) return setError('Hãy chọn ngày.');
    void run(async () => {
      await repo.putRow('transactions', {
        ...initial,
        id,
        kind,
        amount,
        category_id: chosen,
        occurred_on: day,
        note: note.trim(),
      });
      onSaved(monthOf(day));
      if (initial) {
        showUndo('Đã sửa khoản', async () => {
          await repo.restoreVersion('transactions', initial);
          onSaved(monthOf(initial.occurred_on));
        });
      } else {
        showUndo('Đã thêm khoản', async () => void (await repo.softDelete('transactions', id)));
      }
    });
  }

  function remove() {
    void run(async () => {
      await repo.softDelete('transactions', id);
      onClose();
      showUndo('Đã xóa khoản', async () => void (await repo.undelete('transactions', id)));
    });
  }

  function restore(version: Transaction) {
    void run(async () => {
      await repo.restoreVersion('transactions', version);
      onSaved(monthOf(version.occurred_on));
      showUndo('Đã khôi phục bản cũ', async () => {
        await repo.restoreVersion('transactions', initial!);
      });
    });
  }

  function onAmount(e: ChangeEvent<HTMLInputElement>) {
    const { value, selectionStart } = e.target;
    setAmountText(tidyAmount(value, amountText, selectionStart === value.length));
  }

  function addUnit(unit: string) {
    setAmountText(amountText + unit);
    amountInput.current?.focus();
  }

  if (showHistory && initial) {
    return (
      <HistoryPanel
        table="transactions"
        row={initial}
        describe={(old, current) => describeChanges(categories, old, current)}
        onRestore={restore}
        onBack={() => setShowHistory(false)}
      />
    );
  }

  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="row">
        <button type="button" className="quiet back" onClick={onClose}>
          ‹ Hủy
        </button>
        <h1 className="grow">{initial ? 'Sửa khoản' : 'Thêm khoản'}</h1>
        {initial && (
          <button type="button" className="quiet" onClick={() => setShowHistory(true)}>
            Lịch sử
          </button>
        )}
      </div>

      <div className="row" role="group" aria-label="Loại">
        {KINDS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="chip grow"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="field">
        <label htmlFor="amount">Số tiền</label>
        <input
          id="amount"
          ref={amountInput}
          className="amount"
          inputMode="decimal"
          autoComplete="off"
          autoFocus={!initial}
          placeholder="45k"
          value={amountText}
          onChange={onAmount}
          aria-describedby="amount-hint"
        />
        <div className="row">
          <span id="amount-hint" className="grow muted" aria-live="polite">
            {amount !== null
              ? formatVnd(amount)
              : amountText.trim()
                ? 'Chưa hiểu số tiền này'
                : 'Gõ 45k, 1tr2 hoặc 1.500.000'}
          </span>
          {[
            ['nghìn', 'k'],
            ['triệu', 'tr'],
          ].map(([label, unit]) => (
            <button
              key={unit}
              type="button"
              className="chip"
              disabled={!/^[\d.,]*\d$/.test(amountText)}
              // Giữ con trỏ ở ô số tiền, để bàn phím điện thoại không đóng lại.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => addUnit(unit!)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="categories">
        <legend>Danh mục</legend>
        {choices.map((c) => (
          <label key={c.id}>
            <input
              type="radio"
              name="category"
              aria-label={c.name}
              checked={chosen === c.id}
              onChange={() => setCategoryId(c.id)}
            />
            <CategoryIcon category={c} />
            {c.name}
            {c.deleted_at !== null && ' (đã xóa)'}
          </label>
        ))}
      </fieldset>

      <label className="field">
        Ngày
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      </label>
      <label className="field">
        Ghi chú
        <input value={note} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
      </label>

      {error && (
        <p className="notice danger" role="alert">
          {error}
        </p>
      )}
      <div className="row save-bar">
        {initial && (
          <button type="button" className="danger" onClick={remove}>
            Xóa
          </button>
        )}
        <button className="primary grow">Lưu</button>
      </div>
    </form>
  );
}
