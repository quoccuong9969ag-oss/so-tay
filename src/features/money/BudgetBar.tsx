import { useLiveQuery } from 'dexie-react-hooks';
import { useSession } from '../../app/sessionContext';
import type { Category, MonthSummary } from '../../data/types';
import { formatVnd } from '../../lib/money';
import { budgetProgress } from './budget';

interface Props {
  name: string;
  limit: number;
  spent: number;
}

export function BudgetBar({ name, limit, spent }: Props) {
  const { percent, left, level } = budgetProgress(limit, spent);
  return (
    <div className="budget" role="group" aria-label={`Ngân sách ${name}`}>
      <span className="grow">
        Ngân sách {name} <span className="muted">{formatVnd(limit)}</span>
      </span>
      <strong>{percent}%</strong>
      <div className="track">
        <div className={`fill ${level}`} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <small>
        {level === 'over' && '⚠ '}
        {left >= 0 ? `Còn ${formatVnd(left)}` : `Vượt ${formatVnd(-left)}`}
      </small>
    </div>
  );
}

interface ListProps {
  summary: MonthSummary;
  categories: Category[];
  /** Chỉ hiện ngân sách tổng và những danh mục sắp hết hoặc đã vượt. */
  onlyUrgent?: boolean;
}

export function BudgetList({ summary, categories, onlyUrgent = false }: ListProps) {
  const { db } = useSession();
  const budgets = useLiveQuery(() => db.budgets.toArray(), [db]);
  const active = (budgets ?? []).filter((b) => b.deleted_at === null && b.amount > 0);
  const total = active.find((b) => b.category_id === null);
  const spentOn = (id: string) =>
    summary.categories.find((c) => c.category_id === id && c.kind === 'expense')?.total ?? 0;

  const bars = categories.flatMap((c) => {
    const budget = active.find((b) => b.category_id === c.id);
    if (!budget || c.deleted_at !== null) return [];
    const spent = spentOn(c.id);
    if (onlyUrgent && budgetProgress(budget.amount, spent).level === 'ok') return [];
    return [<BudgetBar key={c.id} name={c.name} limit={budget.amount} spent={spent} />];
  });
  if (!total && bars.length === 0) return null;
  return (
    <div className="card stack">
      {total && <BudgetBar name="tháng" limit={total.amount} spent={summary.expense} />}
      {bars}
    </div>
  );
}
