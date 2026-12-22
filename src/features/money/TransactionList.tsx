import type { Category, Kind, Transaction } from '../../data/types';
import { formatDay } from '../../lib/dates';
import { formatVnd } from '../../lib/money';
import { CategoryIcon } from './CategoryIcon';
import type { DaySummary } from './summary';
import { categoryName } from './useCategories';

export const signed = (kind: Kind, amount: number) =>
  `${kind === 'income' ? '+' : '-'}${formatVnd(amount)}`;

interface Props {
  days: DaySummary[];
  categories: Category[];
  onOpen: (row: Transaction) => void;
}

export function TransactionList({ days, categories, onOpen }: Props) {
  return days.map((day) => (
    <section key={day.date}>
      <h2 className="day">
        <span>{formatDay(day.date)}</span>
        <span>
          {day.income > 0 && signed('income', day.income)}
          {day.income > 0 && day.expense > 0 && ' · '}
          {day.expense > 0 && signed('expense', day.expense)}
        </span>
      </h2>
      <ul className="card plain transactions">
        {day.rows.map((row) => {
          const name = categoryName(categories, row.category_id);
          const amount = signed(row.kind, row.amount);
          return (
            <li key={row.id}>
              <button
                type="button"
                aria-label={`Sửa khoản ${name} ${amount}${row.note && `, ${row.note}`}`}
                onClick={() => onOpen(row)}
              >
                <CategoryIcon category={categories.find((c) => c.id === row.category_id)} />
                <span className="grow">
                  {name}
                  {row.note && <small>{row.note}</small>}
                </span>
                <span className={row.kind}>{amount}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}
