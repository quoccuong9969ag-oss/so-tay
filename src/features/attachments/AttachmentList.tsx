import { useState } from 'react';
import { useSession } from '../../app/sessionContext';
import type { Attachment } from '../../data/types';
import { saveFile } from '../settings/saveFile';
import { isImage } from './addFiles';
import { useAttachment } from './useAttachment';

interface Props {
  attachments: Attachment[];
  onRemove: (sha: string) => void;
}

const WHY = {
  'need-network': 'Cần có mạng để tải về.',
  missing: 'Chưa có trên GitHub. Máy đã thêm nó cần mở app để gửi lên.',
};

function sizeText(bytes: number): string {
  const kb = bytes / 1024;
  const [value, unit] = kb < 1000 ? [Math.max(1, Math.round(kb)), 'KB'] : [kb / 1024, 'MB'];
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ${unit}`;
}

export function AttachmentList({ attachments, onRemove }: Props) {
  if (attachments.length === 0) return null;
  const removeButton = (a: Attachment) => (
    <button type="button" className="quiet remove" aria-label={`Gỡ ${a.name}`}
      title="Gỡ khỏi ghi chú" onClick={() => onRemove(a.sha)}>
      ✕
    </button>
  );
  return (
    <ul className="attachments" aria-label="Ảnh và file">
      {attachments.map((a) => (
        <li key={a.sha} className={isImage(a) ? 'image' : undefined}>
          {isImage(a) ? <ImageItem attachment={a} /> : <FileItem attachment={a} />}
          {removeButton(a)}
        </li>
      ))}
    </ul>
  );
}

function ImageItem({ attachment }: { attachment: Attachment }) {
  const { loaded, url, retry } = useAttachment(attachment);
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);

  if (broken) return <FileItem attachment={attachment} />;
  if (loaded.state === 'loading') return <p className="muted">Đang tải {attachment.name}…</p>;
  if (loaded.state !== 'ready') {
    return (
      <div className="stack">
        <p className="muted">
          {attachment.name}: {loaded.state === 'error' ? loaded.message : WHY[loaded.state]}
        </p>
        <button type="button" onClick={retry}>
          Thử lại
        </button>
      </div>
    );
  }
  return (
    <>
      <button type="button" className="picture" aria-label={`Xem ảnh ${attachment.name}`}
        onClick={() => setOpen(true)}>
        <img src={url} alt="" onError={() => setBroken(true)} />
      </button>
      {open && <Viewer file={loaded.value} url={url!} onClose={() => setOpen(false)} />}
    </>
  );
}

function Viewer({ file, url, onClose }: { file: File; url: string; onClose: () => void }) {
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={file.name}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <img src={url} alt={file.name} onClick={onClose} />
      <div className="row end">
        <SaveButton file={file} />
        <button type="button" autoFocus onClick={onClose}>
          Đóng
        </button>
      </div>
    </div>
  );
}

function SaveButton({ file }: { file: File }) {
  const [error, setError] = useState('');
  return (
    <button type="button"
      onClick={() => void saveFile(file).catch(() => setError('Chưa lưu được, bấm để thử lại'))}>
      {error || 'Lưu về máy'}
    </button>
  );
}

function FileItem({ attachment }: { attachment: Attachment }) {
  const { cache } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');

  async function save() {
    let ready = file;
    if (!ready) {
      setStatus('Đang tải…');
      const loaded = await cache.openAttachment(attachment.sha);
      if (loaded.state !== 'ready') {
        const why = loaded.state === 'error' ? loaded.message : loaded.state === 'loading' ? '' : WHY[loaded.state];
        return setStatus(why);
      }
      ready = new File([loaded.value], attachment.name, { type: attachment.type });
      setFile(ready);
    }
    setStatus('');
    // Tải lâu quá thì trình duyệt không còn coi là do người dùng bấm, và từ chối mở bảng chia sẻ.
    await saveFile(ready).catch(() => setStatus('Đã tải xong, bấm lần nữa để lưu.'));
  }

  return (
    <button type="button" className="file" onClick={() => void save()}>
      <span aria-hidden="true">📎</span>
      <span className="grow">
        {attachment.name}
        <small role="status">{status || sizeText(attachment.size)}</small>
      </span>
    </button>
  );
}
