import type { Transaction } from './types';

/** Khoản thu chi bịa cho test. */
export function testTransaction(patch: Partial<Transaction> = {}): Transaction {
  const occurred_on = patch.occurred_on ?? '2026-12-22';
  return {
    id: 't1', kind: 'expense', amount: 45_000, category_id: 'c1', note: '',
    occurred_on, bucket: occurred_on.slice(0, 7), created_at: 1, updated_at: 1, deleted_at: null,
    ...patch,
  };
}
