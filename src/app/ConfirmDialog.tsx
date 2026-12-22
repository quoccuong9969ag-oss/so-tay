import { type ReactNode, useId } from 'react';

interface Props {
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** Hỏi lại trước một việc không hoàn tác được. */
export function ConfirmDialog({ title, confirmLabel, onConfirm, onCancel, children }: Props) {
  const id = useId();
  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={id}>
        <h2 id={id}>{title}</h2>
        {children}
        <div className="row end">
          <button type="button" onClick={onCancel} autoFocus>
            Hủy
          </button>
          <button type="button" className="danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
