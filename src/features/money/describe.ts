import type { Category, Transaction } from '../../data/types';
import { formatDate } from '../../lib/dates';
import { formatVnd } from '../../lib/money';
import { categoryName } from './useCategories';

const KIND = { expense: 'Chi', income: 'Thu' };

/** Các chỗ khác nhau giữa hai bản của một khoản, như "Số tiền: 45.000 ₫ → 54.000 ₫". */
export function describeChanges(
  categories: Category[],
  old: Transaction,
  current: Transaction,
): string[] {
  const facts = (t: Transaction): [string, string][] => [
    ['Loại', KIND[t.kind]],
    ['Số tiền', formatVnd(t.amount)],
    ['Danh mục', categoryName(categories, t.category_id)],
    ['Ngày', formatDate(t.occurred_on)],
    ['Ghi chú', t.note || '(trống)'],
    ['Tình trạng', t.deleted_at === null ? 'đang có' : 'đã xóa'],
  ];
  const now = facts(current);
  return facts(old)
    .map(([name, value], i) => ({ name, value, next: now[i]![1] }))
    .filter(({ value, next }) => value !== next)
    .map(({ name, value, next }) => `${name}: ${value} → ${next}`);
}
