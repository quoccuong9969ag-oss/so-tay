import { useMemo } from 'react';
import { useSession } from '../../app/sessionContext';
import { showMessage, showUndo } from '../../app/Toast';
import type { Note, NoteStub } from '../../data/types';
import { noteToText } from './noteToText';
import { moveNote } from './order';

/** Các thao tác lên một ghi chú ngay trong danh sách, không cần mở ra. */
export function useNoteActions() {
  const { cache, repo } = useSession();
  return useMemo(() => {
    /** Bản rút gọn không đủ nội dung để ghi lại, nên luôn lấy bản đầy đủ trước. */
    async function load(id: string): Promise<Note> {
      const loaded = await cache.openNote(id);
      if (loaded.state === 'ready') return loaded.value;
      if (loaded.state === 'need-network') throw new Error('cần có mạng để tải ghi chú này về');
      throw new Error(loaded.state === 'error' ? loaded.message : 'không còn ghi chú này');
    }

    async function change(id: string, work: (note: Note) => Promise<void>): Promise<void> {
      try {
        await work(await load(id));
      } catch (e) {
        showMessage(`Chưa làm được: ${e instanceof Error ? e.message : 'lỗi không rõ'}`);
      }
    }
    // Chữ không đổi thì không cất bản cũ, để lịch sử chỉ gồm những lần sửa đáng xem lại.
    const patch = (note: Note, fields: Partial<Note>) =>
      repo.putRow('notes', { ...note, ...fields }, { snapshot: false });

    return {
      togglePinned: (id: string) =>
        change(id, async (n) => void (await patch(n, { pinned: !n.pinned }))),
      setColor: (id: string, color: string) =>
        change(id, async (n) => void (await patch(n, { color }))),
      toggleArchived: (id: string) =>
        change(id, async (n) => {
          await patch(n, { archived: !n.archived });
          showUndo(n.archived ? 'Đã bỏ lưu trữ' : 'Đã lưu trữ ghi chú', async () => {
            await patch(await load(id), { archived: n.archived });
          });
        }),
      remove: (id: string) =>
        change(id, async () => {
          await repo.softDelete('notes', id);
          showUndo('Đã xóa ghi chú', async () => void (await repo.undelete('notes', id)));
        }),
      copyText: (id: string) =>
        change(id, async (n) => {
          await navigator.clipboard.writeText(noteToText(n));
          showMessage('Đã chép nội dung');
        }),
      /** Đưa ghi chú tới vị trí `to` trong `notes`. */
      async move(notes: (Note | NoteStub)[], id: string, to: number): Promise<void> {
        try {
          const positions = [...moveNote(notes, id, to, Date.now())];
          // Tải đủ rồi mới ghi, để mất mạng giữa chừng không xếp dở.
          const rows = await Promise.all(positions.map(([other]) => load(other)));
          for (const [i, row] of rows.entries()) await patch(row, { position: positions[i]![1] });
        } catch (e) {
          showMessage(`Chưa dời được: ${e instanceof Error ? e.message : 'lỗi không rõ'}`);
          throw e;
        }
      },
    };
  }, [cache, repo]);
}
export type NoteActions = ReturnType<typeof useNoteActions>;
