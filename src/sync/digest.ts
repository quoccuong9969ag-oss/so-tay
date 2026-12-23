import type { MonthPart, MonthSummary, Note, NoteStub, Transaction } from '../data/types';

const SNIPPET_LENGTH = 100;

export function makeStub(note: Note): NoteStub {
  const text = note.kind === 'checklist' ? note.items.map((i) => i.text).join('\n') : note.body;
  return {
    id: note.id,
    kind: note.kind,
    title: note.title,
    snippet: Array.from(text).slice(0, SNIPPET_LENGTH).join(''),
    color: note.color,
    labels: note.labels,
    pinned: note.pinned,
    archived: note.archived,
    ...(note.attachments && { attachments: note.attachments }),
    ...(note.position !== undefined && { position: note.position }),
    ...(note.purged && { purged: note.purged }),
    created_at: note.created_at,
    deleted_at: note.deleted_at,
    updated_at: note.updated_at,
    stub: true,
  };
}

/** Tổng của một tháng theo `occurred_on`. Khoản đã xóa hoặc thuộc tháng khác thì không tính. */
export function makeMonthSummary(month: string, rows: Transaction[]): MonthSummary {
  return addSummaries(
    month,
    rows
      .filter((r) => r.deleted_at === null && r.occurred_on.startsWith(month))
      .map(({ kind, amount, occurred_on, category_id }) => {
        const income = kind === 'income' ? amount : 0;
        const expense = kind === 'expense' ? amount : 0;
        return {
          month,
          income,
          expense,
          days: [{ date: occurred_on, income, expense }],
          categories: [{ category_id, kind, total: amount, count: 1 }],
        };
      }),
  );
}

export function addSummaries(month: string, parts: MonthSummary[]): MonthSummary {
  const days = new Map<string, MonthSummary['days'][number]>();
  const categories = new Map<string, MonthSummary['categories'][number]>();
  let income = 0;
  let expense = 0;
  for (const part of parts) {
    income += part.income;
    expense += part.expense;
    for (const d of part.days) {
      const sum = days.get(d.date) ?? { date: d.date, income: 0, expense: 0 };
      sum.income += d.income;
      sum.expense += d.expense;
      days.set(d.date, sum);
    }
    for (const c of part.categories) {
      const key = `${c.kind}/${c.category_id}`;
      const sum = categories.get(key) ?? { ...c, total: 0, count: 0 };
      sum.total += c.total;
      sum.count += c.count;
      categories.set(key, sum);
    }
  }
  return {
    month,
    income,
    expense,
    days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    categories: [...categories.values()].sort(
      (a, b) => b.total - a.total || (a.category_id < b.category_id ? -1 : 1),
    ),
  };
}

/** Phần góp của một file vào từng tháng mà nó có chứa. */
export function makeMonthParts(path: string, rows: Transaction[]): MonthPart[] {
  const months = new Set(
    rows.filter((r) => r.deleted_at === null).map((r) => r.occurred_on.slice(0, 7)),
  );
  return [...months].map((month) => ({ path, ...makeMonthSummary(month, rows) }));
}
