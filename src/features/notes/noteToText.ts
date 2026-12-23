import type { Note } from '../../data/types';

/**
 * Ghi chú ở dạng chữ. Checklist của bản 1.0 thành các dòng ☐ ☑, không bỏ dòng nào;
 * kho chỉ đổi theo khi người dùng sửa ghi chú, và bản checklist vẫn nằm trong lịch sử.
 */
export function asText(note: Note): Note {
  if (note.kind === 'text') return note;
  const lines = note.items.map((i) => `${i.done ? '☑' : '☐'} ${i.text}`);
  return { ...note, kind: 'text', body: [note.body, ...lines].filter(Boolean).join('\n'), items: [] };
}

/** Toàn bộ chữ của ghi chú, để so hai bản theo dòng hoặc chép ra ngoài. */
export function noteToText(note: Note): string {
  const { title, body, attachments = [] } = asText(note);
  return [title, body, ...attachments.map((a) => `📎 ${a.name}`)].filter(Boolean).join('\n');
}
