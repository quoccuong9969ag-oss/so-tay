import type { Kind, Transaction } from '../../data/types';

export interface DaySummary {
  date: string;
  income: number;
  expense: number;
  rows: Transaction[];
}
export interface Summary {
  income: number;
  expense: number;
  balance: number;
  /** Ngày mới trước, trong ngày thì khoản ghi sau trước. */
  byDay: DaySummary[];
  /** Lớn trước. */
  byCategory: { category_id: string; kind: Kind; total: number }[];
}

export function summarize(rows: Transaction[]): Summary {
  const days = new Map<string, DaySummary>();
  const categories = new Map<string, Summary['byCategory'][number]>();
  const total = { income: 0, expense: 0 };

  for (const row of rows) {
    if (row.deleted_at !== null) continue;
    const { kind, amount, category_id, occurred_on } = row;
    total[kind] += amount;

    const day = days.get(occurred_on) ?? { date: occurred_on, income: 0, expense: 0, rows: [] };
    day[kind] += amount;
    day.rows.push(row);
    days.set(occurred_on, day);

    const key = `${kind}/${category_id}`;
    const category = categories.get(key) ?? { category_id, kind, total: 0 };
    category.total += amount;
    categories.set(key, category);
  }

  for (const day of days.values()) {
    day.rows.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1));
  }
  return {
    ...total,
    balance: total.income - total.expense,
    byDay: [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1)),
    byCategory: [...categories.values()].sort(
      (a, b) => b.total - a.total || (a.category_id < b.category_id ? -1 : 1),
    ),
  };
}
