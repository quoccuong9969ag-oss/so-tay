import { stableId } from '../lib/ids';
import type { Category, Kind } from './types';

type Seed = [slug: string, name: string, icon: string, color: string];

const EXPENSE: Seed[] = [
  ['an-uong', 'Ăn uống', '🍜', '#ea580c'],
  ['di-lai', 'Đi lại', '⛽', '#2563eb'],
  ['nha-o', 'Nhà ở', '🏠', '#7c3aed'],
  ['hoa-don', 'Hóa đơn', '🧾', '#0891b2'],
  ['mua-sam', 'Mua sắm', '🛍️', '#db2777'],
  ['suc-khoe', 'Sức khỏe', '💊', '#dc2626'],
  ['giai-tri', 'Giải trí', '🎬', '#9333ea'],
  ['gia-dinh', 'Gia đình', '👪', '#ca8a04'],
  ['khac', 'Khác', '📦', '#57534e'],
];
const INCOME: Seed[] = [
  ['luong', 'Lương', '💼', '#16a34a'],
  ['thuong', 'Thưởng', '🎁', '#0d9488'],
  ['khac', 'Khác', '💰', '#57534e'],
];

const build = (kind: Kind, seeds: Seed[]): Category[] =>
  seeds.map(([slug, name, icon, color], sort_order) => ({
    id: stableId(`category:${kind}-${slug}`),
    kind, name, icon, color, sort_order,
    // Cũ hơn mọi bản người dùng đã sửa, nên không bao giờ thắng khi hợp nhất.
    created_at: 0,
    updated_at: 1,
    deleted_at: null,
  }));

export const defaultCategories = (): Category[] => [
  ...build('expense', EXPENSE),
  ...build('income', INCOME),
];
