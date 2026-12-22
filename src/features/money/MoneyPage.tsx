import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useSession } from '../../app/sessionContext';
import type { Transaction } from '../../data/types';
import { addMonths, formatMonth, monthOf, todayLocal } from '../../lib/dates';
import { formatVnd } from '../../lib/money';
import { fold } from '../../lib/text';
import { summarize } from './summary';
import { TransactionForm } from './TransactionForm';
import { TransactionList } from './TransactionList';
import { useMonth } from './useMonth';
import { categoryName, useCategories } from './useCategories';

export function MoneyPage() {
  const [month, setMonth] = useState(() => monthOf(todayLocal()));
  const [text, setText] = useState('');
  // Form mở ngay trong trang này, không qua địa chỉ mới: iPhone chỉ tự bật bàn phím khi ô nhập
  // được chọn ngay trong lúc xử lý cú chạm.
  const [form, setForm] = useState<{ initial: Transaction | null } | null>(null);
  const categories = useCategories();
  const { cache } = useSession();
  const total = useLiveQuery(() => cache.monthSummary(month), [cache, month]);
  const { rows, status, retry } = useMonth(month);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [form]);

  if (form) {
    return (
      <TransactionForm
        initial={form.initial}
        categories={categories}
        onClose={() => setForm(null)}
        onSaved={(savedMonth) => {
          setMonth(savedMonth);
          setForm(null);
        }}
      />
    );
  }

  const words = fold(text).split(/\s+/).filter(Boolean);
  const found = rows.filter((r) => {
    const haystack = fold(`${r.note} ${categoryName(categories, r.category_id)}`);
    return words.every((w) => haystack.includes(w));
  });

  return (
    <div className="stack">
      <div className="month">
        <button
          type="button"
          className="quiet"
          aria-label="Tháng trước"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          ‹
        </button>
        <h1>{formatMonth(month)}</h1>
        <button
          type="button"
          className="quiet"
          aria-label="Tháng sau"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          ›
        </button>
      </div>
      {total && (
        <dl className="card facts">
          <dt>Thu</dt>
          <dd className="income" aria-label="Tổng thu">
            {formatVnd(total.income)}
          </dd>
          <dt>Chi</dt>
          <dd className="expense" aria-label="Tổng chi">
            {formatVnd(total.expense)}
          </dd>
          <dt>Còn lại</dt>
          <dd aria-label="Còn lại">{formatVnd(total.income - total.expense)}</dd>
        </dl>
      )}
      <input
        type="search"
        aria-label="Tìm khoản"
        placeholder="Tìm trong tháng này"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {status.state === 'loading' && <p role="status">Đang tải các khoản…</p>}
      {(status.state === 'need-network' || status.state === 'error') && (
        <div className="notice row" role="alert">
          <span className="grow">
            {status.state === 'error'
              ? `Không mở được các khoản: ${status.message}`
              : 'Cần có mạng để xem đủ các khoản của tháng này. Tổng ở trên vẫn đúng.'}
          </span>
          <button type="button" onClick={retry}>
            Thử lại
          </button>
        </div>
      )}
      <TransactionList
        days={summarize(found).byDay}
        categories={categories}
        onOpen={(initial) => setForm({ initial })}
      />
      {status.state === 'ready' && found.length === 0 && (
        <p className="muted">
          {words.length > 0
            ? 'Không tìm thấy khoản nào trong tháng này.'
            : 'Tháng này chưa có khoản nào. Bấm + để ghi khoản đầu tiên.'}
        </p>
      )}
      <button
        type="button"
        className="primary add"
        aria-label="Thêm khoản"
        onClick={() => setForm({ initial: null })}
      >
        +
      </button>
    </div>
  );
}
