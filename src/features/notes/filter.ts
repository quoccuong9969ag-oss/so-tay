import type { Note, NoteStub } from '../../data/types';
import { fold } from '../../lib/text';
import { byPosition } from './order';

export type NoteView = 'active' | 'archived' | 'trash';
export interface NoteQuery {
  text: string;
  label?: string;
  view: NoteView;
}

const viewOf = (n: Note | NoteStub): NoteView =>
  n.deleted_at !== null ? 'trash' : n.archived ? 'archived' : 'active';

const searchText = (n: Note | NoteStub) =>
  fold(
    [
      n.title,
      ...('stub' in n ? [n.snippet] : [n.body, ...n.items.map((i) => i.text)]),
      ...n.labels,
      ...(n.attachments ?? []).map((a) => a.name),
    ].join('\n'),
  );

/** Lọc và tìm không phân biệt dấu. Ghi chú đã dọn chỉ tìm được trong tiêu đề, đoạn đầu và nhãn. */
export function filterNotes(notes: (Note | NoteStub)[], { text, label, view }: NoteQuery) {
  const words = fold(text).split(/\s+/).filter(Boolean);
  const found = notes
    .filter((n) => viewOf(n) === view && (label === undefined || n.labels.includes(label)))
    .filter((n) => {
      const haystack = words.length > 0 ? searchText(n) : '';
      return words.every((w) => haystack.includes(w));
    })
    .sort(view === 'trash' ? (a, b) => b.updated_at - a.updated_at : byPosition);
  const isPinned = (n: Note | NoteStub) => n.pinned && view !== 'trash';
  return { pinned: found.filter(isPinned), others: found.filter((n) => !isPinned(n)) };
}
