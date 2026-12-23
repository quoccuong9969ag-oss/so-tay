import type { Note } from '../../data/types';

export const emptyNote = (id: string): Note => ({
  id,
  kind: 'text',
  title: '',
  body: '',
  items: [],
  color: 'none',
  labels: [],
  pinned: false,
  archived: false,
  created_at: 0,
  updated_at: 0,
  deleted_at: null,
});
