import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useSession } from '../../app/sessionContext';
import type { Category, MonthSummary } from '../../data/types';
import { addMonths, formatMonth } from '../../lib/dates';
import { formatShort, formatVnd } from '../../lib/money';
import { BudgetList } from './BudgetBar';
import { CategoryIcon } from './CategoryIcon';
import { categoryName } from './useCategories';

const MONTHS = 12;

interface Props {
  month: string;
  categories: Category[];
  onOpenCategory: (id: string) => void;
}

/** Chỉ dùng tổng hợp từng tháng, nên xem được cả khi mất mạng và các khoản đã dọn khỏi máy. */
export function ReportPage({ month, categories, onOpenCategory }: Props) {
  const { cache } = useSession();
  const year = useLiveQuery(
    () =>
      Promise.all(
        Array.from({ length: MONTHS }, (_, i) => cache.monthSummary(addMonths(month, i + 1 - MONTHS))),
      ),
    [cache, month],
  );
  if (!year || year.at(-1)!.month !== month) return null;
  const [previous, current] = year.slice(-2) as [MonthSummary, MonthSummary];

  return (
    <>
      <BudgetList summary={current} categories={categories} />
      <section className="card stack">
        <h2>So với tháng trước</h2>
        <p>{compare('Chi', current.expense, previous.expense)}</p>
        <p>{compare('Thu', current.income, previous.income)}</p>
      </section>
      <ByCategory summary={current} categories={categories} onOpen={onOpenCategory} />
      <YearChart key={month} year={year} />
    </>
  );
}

function compare(name: string, now: number, before: number): string {
  if (now === before) return `${name} bằng tháng trước (${formatVnd(now)}).`;
  const change = Math.abs(now - before);
  const percent = before > 0 ? ` (${Math.round((change * 100) / before)}%)` : '';
  return `${name} ${now > before ? 'nhiều' : 'ít'} hơn tháng trước ${formatVnd(change)}${percent}.`;
}

interface ByCategoryProps {
  summary: MonthSummary;
  categories: Category[];
  onOpen: (id: string) => void;
}

function ByCategory({ summary, categories, onOpen }: ByCategoryProps) {
  const rows = summary.categories.filter((c) => c.kind === 'expense');
  const largest = rows[0]?.total ?? 0;
  return (
    <section className="card stack">
      <h2>Chi theo danh mục</h2>
      {rows.length === 0 && <p className="muted">Tháng này chưa có khoản chi nào.</p>}
      <ul className="plain bars">
        {rows.map(({ category_id, total }) => {
          const percent = (total * 100) / summary.expense;
          return (
            <li key={category_id}>
              <button type="button" onClick={() => onOpen(category_id)}>
                <CategoryIcon category={categories.find((c) => c.id === category_id)} />
                <span className="grow">
                  <span className="bar-label">
                    <span className="grow">{categoryName(categories, category_id)}</span>
                    <strong>{formatVnd(total)}</strong>
                    <span className="muted">{percent < 1 ? '<1' : Math.round(percent)}%</span>
                  </span>
                  <span className="bar" style={{ width: `${(total * 100) / largest}%` }} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function YearChart({ year }: { year: MonthSummary[] }) {
  const [selected, setSelected] = useState(year.length - 1);
  const largest = Math.max(...year.flatMap((m) => [m.income, m.expense]));
  const height = (amount: number) => ({ height: largest ? `${(amount * 100) / largest}%` : 0 });
  const shown = year[selected]!;

  return (
    <section className="card stack">
      <h2>Thu và chi 12 tháng gần nhất</h2>
      <p className="row legend">
        <span className="key income-fill" /> Thu
        <span className="key expense-fill" /> Chi
      </p>
      <p role="status">
        <strong>{formatMonth(shown.month)}</strong>
        <br />
        Thu {formatVnd(shown.income)} · Chi {formatVnd(shown.expense)}
      </p>
      <div className="year">
        <small className="top">{formatShort(largest)}</small>
        {year.map((m, i) => (
          <button
            key={m.month}
            type="button"
            aria-pressed={i === selected}
            aria-label={`${formatMonth(m.month)}: thu ${formatVnd(m.income)}, chi ${formatVnd(m.expense)}`}
            onClick={() => setSelected(i)}
            onMouseEnter={() => setSelected(i)}
          >
            <span className="columns">
              <span className="income-fill" style={height(m.income)} />
              <span className="expense-fill" style={height(m.expense)} />
            </span>
            <small>{Number(m.month.slice(5))}</small>
          </button>
        ))}
      </div>
      <details>
        <summary>Xem bảng số</summary>
        <table className="numbers" aria-label="Thu và chi 12 tháng">
          <thead>
            <tr>
              <th scope="col">Tháng</th>
              <th scope="col">Thu</th>
              <th scope="col">Chi</th>
            </tr>
          </thead>
          <tbody>
            {year.map((m) => (
              <tr key={m.month}>
                <th scope="row">{formatMonth(m.month).replace('Tháng ', '')}</th>
                <td>{formatVnd(m.income)}</td>
                <td>{formatVnd(m.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
