import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { showMessage } from '../../app/Toast';
import type { Attachment } from '../../data/types';
import { newId } from '../../lib/ids';
import { addFiles, mergeAttachments, pastedFiles } from '../attachments/addFiles';
import { FileButton } from '../attachments/FileButton';
import { AutoTextarea } from './AutoTextarea';
import { emptyNote } from './emptyNote';
import { clearQuickText, loadQuickText, saveQuickText } from './quickText';

/** Ô ghi nhanh ở đầu danh sách. `label`: nhãn đang lọc, gắn luôn để ghi chú mới hiện ra ngay. */
export function QuickNote({ label }: { label?: string }) {
  const { repo } = useSession();
  const navigate = useNavigate();
  const [text, setText] = useState(loadQuickText);
  const [busy, setBusy] = useState(false);

  function change(value: string) {
    setText(value);
    saveQuickText(value);
  }

  async function save(attachments?: Attachment[]): Promise<string | null> {
    const id = newId();
    setText('');
    try {
      await repo.putRow('notes', {
        ...emptyNote(id),
        body: text.trim(),
        labels: label ? [label] : [],
        ...(attachments && { attachments }),
      });
      clearQuickText();
      return id;
    } catch {
      setText(text);
      showMessage('Chưa lưu được ghi chú. Hãy thử lại.');
      return null;
    }
  }

  /** Có ảnh thì mở luôn ghi chú vừa tạo, để xem lại và viết thêm. */
  async function attach(files: File[]) {
    setBusy(true);
    const { added, problems } = await addFiles(repo, files);
    const id = added.length > 0 ? await save(mergeAttachments([], added)) : null;
    setBusy(false);
    if (problems.length > 0) showMessage(`Chưa chèn được: ${problems.join('; ')}`);
    if (id) void navigate(`/ghi-chu/${id}`);
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!busy && text.trim()) void save();
  }

  return (
    <form className="quick-note" onSubmit={submit}>
      <AutoTextarea
        aria-label="Ghi chú nhanh"
        placeholder="Ghi chú…"
        value={text}
        readOnly={busy}
        onText={change}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          submit();
        }}
        onPaste={(e) => {
          const files = pastedFiles(e.clipboardData);
          if (files.length === 0) return;
          e.preventDefault();
          void attach(files);
        }}
      />
      {text.trim() && (
        <button className="primary" disabled={busy}>
          Lưu
        </button>
      )}
      <FileButton busy={busy} onFiles={(files) => void attach(files)} />
    </form>
  );
}
