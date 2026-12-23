import { type FormEvent, useState } from 'react';
import { ConfirmDialog } from '../../app/ConfirmDialog';
import type { AppDb } from '../../data/db';
import { unsentCount } from '../../data/unsent';
import { createGitHubRemote, type GitHubConfig } from '../../sync/github';
import type { Remote } from '../../sync/remote';
import {
  type Connection,
  parseConnection,
  saveConnection,
  verifyConnection,
  wouldReplaceData,
} from './connection';

interface Props {
  db: AppDb;
  /** Kết nối đang dùng, khi người dùng muốn thay token hoặc đổi repo. */
  initial?: Connection;
  makeRemote?: (config: GitHubConfig) => Pick<Remote, 'check'>;
}

/** Lưu xong thì app tự mở lại với kết nối mới (xem watchConnection). */
export function ConnectPage({ db, initial, makeRemote = createGitHubRemote }: Props) {
  const [form, setForm] = useState({
    owner: initial?.owner ?? '',
    repo: initial?.repo ?? '',
    token: '',
    expires_on: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replacing, setReplacing] = useState<{ next: Connection; unsent: number } | null>(null);

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
    autoComplete: 'off',
    autoCapitalize: 'none',
    spellCheck: false,
  });

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const next = parseConnection(form);
      await verifyConnection(makeRemote(next));
      // Xin trình duyệt đừng tự xóa dữ liệu khi máy sắp đầy. Bị từ chối thì vẫn dùng được.
      await (navigator.storage as StorageManager | undefined)?.persist?.().catch(() => false);
      if (await wouldReplaceData(db, next)) {
        setReplacing({ next, unsent: await unsentCount(db) });
      } else {
        await saveConnection(db, next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không rõ');
    }
    setBusy(false);
  }

  return (
    <form
      className="stack"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="field">
        Tài khoản GitHub
        <input {...field('owner')} required />
      </label>
      <label className="field">
        Tên repo dữ liệu (private)
        <input {...field('repo')} placeholder="so-tay-data" required />
      </label>
      <div className="field">
        <label htmlFor="token">Token</label>
        <input id="token" type="password" {...field('token')} placeholder="github_pat_…" required />
        <small>
          Tạo tại{' '}
          <a
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noopener noreferrer"
          >
            trang token của GitHub
          </a>
          : chọn đúng repo dữ liệu, quyền Contents ở mức Read and write. Token chỉ lưu trên máy này.
        </small>
      </div>
      <label className="field">
        Token hết hạn ngày (không bắt buộc, để app nhắc trước)
        <input type="date" {...field('expires_on')} />
      </label>
      {error && (
        <p className="notice danger" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Đang kiểm tra…' : 'Kết nối'}
      </button>
      {replacing && (
        <ConfirmDialog
          title="Đổi sang repo khác?"
          confirmLabel="Xóa và đổi repo"
          onConfirm={() => void saveConnection(db, replacing.next)}
          onCancel={() => setReplacing(null)}
        >
          <p>Dữ liệu của repo cũ sẽ được xóa khỏi máy này. Phần đã gửi vẫn còn trên GitHub.</p>
          {replacing.unsent > 0 && (
            <p className="danger-text">{replacing.unsent} thay đổi chưa gửi sẽ mất.</p>
          )}
        </ConfirmDialog>
      )}
    </form>
  );
}
