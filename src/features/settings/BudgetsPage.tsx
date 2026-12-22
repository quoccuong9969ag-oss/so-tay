import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { formatVnd, parseVnd } from '../../lib/money';
import { budgetId } from '../money/budget';
import { useCategories } from '../money/useCategories';

export function BudgetsPage() {
  const { db } = useSession();
  const categories = useCategories().filter((c) => c.kind === 'expense' && c.deleted_at === null);
  const budgets = useLiveQuery(() => db.budgets.toArray(), [db]);
  const amountOf = (categoryId: string | null) =>
    budgets?.find((b) => b.category_id === categoryId && b.deleted_at === null)?.amount ?? null;

  return (
    <div className="stack">
      <Link to="/cai-dat">‹ Cài đặt</Link>
      <h1>Ngân sách tháng</h1>
      <p className="muted">Áp dụng cho mọi tháng. Để trống là không đặt ngân sách.</p>
      {budgets && (
        <>
          <section className="card">
            <BudgetInput name="Tổng chi cả tháng" categoryId={null} amount={amountOf(null)} />
          </section>
          <section className="card stack">
            <h2>Theo danh mục</h2>
            {categories.map((c) => (
              <BudgetInput key={c.id} name={c.name} categoryId={c.id} amount={amountOf(c.id)} />
            ))}
          </section>
        </>
      )}
    </div>
  );
}

interface InputProps {
  name: string;
  categoryId: string | null;
  amount: number | null;
}

function BudgetInput({ name, categoryId, amount }: InputProps) {
  const { repo } = useSession();
  /** null: không đang sửa, hiện số đã lưu. */
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const id = budgetId(categoryId);
  const typed = text === null ? null : parseVnd(text);

  async function save() {
    if (text === null) return;
    if (text.trim() && typed === null) return setError('Chưa hiểu số tiền này, ví dụ 10tr.');
    try {
      if (typed !== null) {
        await repo.putRow('budgets', { id, category_id: categoryId, amount: typed });
        // Ngân sách từng bị bỏ vẫn là dòng cũ, chỉ đang ở trạng thái đã xóa.
        await repo.undelete('budgets', id);
      } else if (amount !== null) {
        await repo.softDelete('budgets', id);
      }
      // Đã gõ tiếp trong lúc lưu thì giữ chữ đang gõ.
      setText((latest) => (latest === text ? null : latest));
      setError('');
    } catch (e) {
      setError(`Chưa lưu được: ${e instanceof Error ? e.message : 'lỗi không rõ'}`);
    }
  }

  return (
    <form
      className="field"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor={id}>{name}</label>
      <input
        id={id}
        autoComplete="off"
        placeholder="Chưa đặt"
        value={text ?? (amount === null ? '' : formatVnd(amount).replace(' ₫', ''))}
        onChange={(e) => {
          setText(e.target.value);
          setError('');
        }}
        onBlur={() => void save()}
      />
      {typed !== null && <small>{formatVnd(typed)}</small>}
      {error && (
        <small className="danger-text" role="alert">
          {error}
        </small>
      )}
    </form>
  );
}
