import { useSyncExternalStore } from 'react';

const SHOW_MS = 6000;

interface Message {
  text: string;
  undo?: () => Promise<void>;
}
let current: Message | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function show(message: Message | null): void {
  clearTimeout(timer);
  current = message;
  if (message) timer = setTimeout(() => show(null), SHOW_MS);
  listeners.forEach((cb) => cb());
}

/** Báo một việc vừa làm xong, kèm nút Hoàn tác trong 6 giây. */
export function showUndo(text: string, undo: () => Promise<void>): void {
  show({ text, undo });
}

/** Báo một câu ngắn, không có nút. */
export function showMessage(text: string): void {
  show({ text });
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

export function Toast() {
  const message = useSyncExternalStore(subscribe, () => current);

  function undo(run: () => Promise<void>): void {
    show(null);
    run().catch((e: unknown) =>
      show({ text: `Không hoàn tác được: ${e instanceof Error ? e.message : 'lỗi không rõ'}` }),
    );
  }

  return (
    <div className="toast-area" role="status">
      {message && (
        <div className="toast">
          <span className="grow">{message.text}</span>
          {message.undo && (
            <button type="button" onClick={() => undo(message.undo!)}>
              Hoàn tác
            </button>
          )}
        </div>
      )}
    </div>
  );
}
