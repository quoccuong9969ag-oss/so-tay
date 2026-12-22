import { stableId } from '../../lib/ids';

export interface BudgetProgress {
  percent: number;
  /** Âm là đã vượt. */
  left: number;
  level: 'ok' | 'warn' | 'over';
}

const WARN_PERCENT = 80;

export function budgetProgress(limit: number, spent: number): BudgetProgress {
  const level =
    spent > limit ? 'over' : spent * 100 >= limit * WARN_PERCENT ? 'warn' : 'ok';
  // Làm tròn về phía không trái với mức: 79,9% không hiện thành 80%, 100,1% không hiện thành 100%.
  const percent = (level === 'over' ? Math.ceil : Math.floor)((spent * 100) / limit);
  return { percent, left: limit - spent, level };
}

/** Mỗi loại ngân sách có một id cố định, nên hai máy cùng đặt thì vẫn chỉ là một dòng. */
export const budgetId = (categoryId: string | null) => stableId(`budget:${categoryId ?? 'total'}`);
