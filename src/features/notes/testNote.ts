import type { Note } from '../../data/types';

/** Ghi chú bịa cho test. */
export function testNote(patch: Partial<Note> = {}): Note {
  return {
    id: 'n1', kind: 'text', title: '', body: '', items: [], color: 'none', labels: [],
    pinned: false, archived: false, created_at: 1, updated_at: 1, deleted_at: null, ...patch,
  };
}
