import type { Note } from '../../data/types';

/** Ghi chú dạng chữ, để so hai bản theo dòng. */
export function noteToText({ kind, title, body, items }: Note): string {
  const content =
    kind === 'text' ? body : items.map((i) => `${i.done ? '☑' : '☐'} ${i.text}`).join('\n');
  return [title, content].filter(Boolean).join('\n');
}
