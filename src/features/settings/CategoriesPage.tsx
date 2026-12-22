import { useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { showUndo } from '../../app/Toast';
import type { Category, Kind } from '../../data/types';
import { newId } from '../../lib/ids';
import { CategoryIcon } from '../money/CategoryIcon';
import { useCategories } from '../money/useCategories';

const KINDS: [Kind, string][] = [
  ['expense', 'Chi'],
  ['income', 'Thu'],
];
type CategoryDraft = Omit<Category, 'created_at' | 'updated_at' | 'deleted_at'>;

export function CategoriesPage() {
  const { repo } = useSession();
  const categories = useCategories().filter((c) => c.deleted_at === null);
  const [editing, setEditing] = useState<CategoryDraft | null>(null);

  async function move(list: Category[], from: number, to: number) {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    for (const [sort_order, c] of next.entries()) {
      if (c.sort_order !== sort_order) await repo.putRow('categories', { ...c, sort_order });
    }
  }

  async function remove(c: Category) {
    await repo.softDelete('categories', c.id);
    showUndo(`Đã xóa danh mục ${c.name}`, async () => {
      await repo.undelete('categories', c.id);
    });
  }

  return (
    <div className="stack">
      <Link to="/cai-dat">‹ Cài đặt</Link>
      <h1>Danh mục thu chi</h1>
      <p className="muted">Xóa danh mục không làm mất khoản đã ghi; khoản cũ vẫn hiện tên của nó.</p>
      {KINDS.map(([kind, title]) => {
        const list = categories.filter((c) => c.kind === kind);
        return (
          <section key={kind} className="card stack" aria-label={title}>
            <h2>{title}</h2>
            <ul className="plain">
              {list.map((c, i) => (
                <li key={c.id} className="row">
                  <CategoryIcon category={c} />
                  <span className="grow name">{c.name}</span>
                  <button type="button" className="quiet" aria-label={`Chuyển ${c.name} lên`}
                    disabled={i === 0} onClick={() => void move(list, i, i - 1)}>
                    ↑
                  </button>
                  <button type="button" className="quiet" aria-label={`Chuyển ${c.name} xuống`}
                    disabled={i === list.length - 1} onClick={() => void move(list, i, i + 1)}>
                    ↓
                  </button>
                  <button type="button" className="quiet" aria-label={`Sửa ${c.name}`}
                    onClick={() => setEditing(c)}>
                    Sửa
                  </button>
                  <button type="button" className="quiet" aria-label={`Xóa ${c.name}`}
                    onClick={() => void remove(c)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() =>
                setEditing({
                  id: newId(),
                  kind,
                  name: '',
                  icon: '🏷️',
                  color: '#0d9488',
                  sort_order: Math.max(-1, ...list.map((c) => c.sort_order)) + 1,
                })
              }
            >
              Thêm danh mục {title.toLowerCase()}
            </button>
          </section>
        );
      })}
      {editing && (
        <CategoryDialog
          key={editing.id}
          initial={editing}
          taken={categories
            .filter((c) => c.kind === editing.kind && c.id !== editing.id)
            .map((c) => c.name)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

interface DialogProps {
  initial: CategoryDraft;
  taken: string[];
  onClose: () => void;
}

function CategoryDialog({ initial, taken, onClose }: DialogProps) {
  const { repo } = useSession();
  const [name, setName] = useState(initial.name);
  const [icon, setIcon] = useState(initial.icon);
  const [color, setColor] = useState(initial.color);
  const [error, setError] = useState('');

  async function save() {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) return setError('Hãy nhập tên danh mục.');
    if (taken.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      return setError('Đã có danh mục tên này.');
    }
    try {
      await repo.putRow('categories', { ...initial, name: clean, icon: icon.trim() || '🏷️', color });
      onClose();
    } catch (e) {
      setError(`Chưa lưu được: ${e instanceof Error ? e.message : 'lỗi không rõ'}`);
    }
  }

  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={initial.name ? 'Sửa danh mục' : 'Thêm danh mục'}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="field">
          Tên
          <input value={name} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          Biểu tượng
          <input value={icon} autoComplete="off" onChange={(e) => setIcon(e.target.value)} />
        </label>
        <label className="field">
          Màu
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
        {error && (
          <p className="notice danger" role="alert">
            {error}
          </p>
        )}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button className="primary">Lưu</button>
        </div>
      </form>
    </div>
  );
}
