import { useLiveQuery } from 'dexie-react-hooks';
import { useSession } from '../../app/sessionContext';
import type { Category } from '../../data/types';

/** Mọi danh mục theo thứ tự đã xếp, kể cả đã xóa: khoản cũ vẫn cần tên của chúng. */
export function useCategories(): Category[] {
  const { db } = useSession();
  const all = useLiveQuery(() => db.categories.toArray(), [db]);
  return (all ?? []).sort((a, b) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : 1));
}

export const categoryName = (categories: Category[], id: string): string =>
  categories.find((c) => c.id === id)?.name ?? 'Danh mục không rõ';
