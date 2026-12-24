import type { Note, NoteStub } from '../data/types';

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
