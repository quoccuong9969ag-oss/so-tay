import {
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { dropIndex } from './order';

const HOLD_MS = 400;
/** Xê dịch dưới ngần này vẫn coi là đứng yên. */
const SLOP_PX = 8;
const SCROLL_ZONE_PX = 90;
const SCROLL_STEP_PX = 12;

interface Options {
  /** Thứ tự hiện tại. Mỗi phần tử `<li data-id>` trong danh sách ứng với một id. */
  ids: string[];
  onMove: (id: string, to: number) => Promise<void>;
  onMenu: (id: string, x: number, y: number) => void;
}

interface Gesture {
  id: string;
  el: HTMLElement;
  mouse: boolean;
  /** press: vừa nhấn; held: đã giữ đủ lâu; drag: đang kéo. */
  phase: 'press' | 'held' | 'drag';
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Chỗ nắm, tính từ góc trên trái của thẻ. */
  grabX: number;
  grabY: number;
}

function moved(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter((x) => x !== id);
  rest.splice(to, 0, id);
  return rest;
}

/**
 * Kéo để sắp xếp và mở menu. Chuột: kéo là dời, bấm phải là menu. Cảm ứng: nhấn giữ rồi kéo là dời,
 * nhấn giữ rồi thả tại chỗ là menu, vuốt ngay thì vẫn cuộn trang như thường.
 */
export function useSortable({ ids, onMove, onMenu }: Options) {
  const list = useRef<HTMLUListElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const stop = useRef<() => void>(() => {});
  const swallowClick = useRef(false);
  const [held, setHeld] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  /** Đã thả, đang chờ kho ghi xong. `before`: thứ tự lúc thả. */
  const [dropped, setDropped] = useState<{ id: string; to: number; before: string } | null>(null);

  const key = ids.join();
  if (dropped && dropped.before !== key) setDropped(null);

  /** Đặt thẻ đang kéo theo con trỏ, tính từ chỗ của nó trong danh sách. */
  function follow(): void {
    const g = gesture.current;
    if (g?.phase !== 'drag') return;
    g.el.style.transform = '';
    const slot = g.el.getBoundingClientRect();
    g.el.style.transform = `translate(${g.x - g.grabX - slot.left}px, ${g.y - g.grabY - slot.top}px)`;
  }

  function target(g: Gesture): number {
    const boxes = [...list.current!.children]
      .filter((el) => (el as HTMLElement).dataset.id !== g.id)
      .map((el) => el.getBoundingClientRect());
    return dropIndex(boxes, g.x, g.y);
  }

  // Dời phần tử thật trong lúc kéo thì trình duyệt ngừng gửi sự kiện cho nó, nên chỉ đổi CSS order.
  useLayoutEffect(follow, [drag]);
  useEffect(() => () => stop.current(), []);

  // Phải chặn cuộn bằng bộ nghe không passive; bộ nghe của React là passive.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const block = (e: TouchEvent) => {
      if (gesture.current && gesture.current.phase !== 'press') e.preventDefault();
    };
    el.addEventListener('touchmove', block, { passive: false });
    return () => el.removeEventListener('touchmove', block);
  }, []);

  function onPointerDown(e: ReactPointerEvent): void {
    swallowClick.current = false;
    if (!e.isPrimary) return stop.current(); // ngón thứ hai chạm vào: đang phóng to, không phải kéo
    const el = (e.target as HTMLElement).closest<HTMLElement>('li[data-id]');
    if (e.button !== 0 || !el || dropped) return;
    stop.current();

    const box = el.getBoundingClientRect();
    const g: Gesture = {
      id: el.dataset.id!, el, mouse: e.pointerType === 'mouse', phase: 'press',
      startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
      grabX: e.clientX - box.left, grabY: e.clientY - box.top,
    };
    gesture.current = g;
    let frame = 0;
    const off = new AbortController();
    const timer = g.mouse
      ? undefined
      : setTimeout(() => {
          g.phase = 'held';
          setHeld(g.id);
        }, HOLD_MS);

    const end = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      off.abort();
      el.style.transform = '';
      gesture.current = null;
      stop.current = () => {};
      setHeld(null);
      setDrag(null);
    };
    stop.current = end;

    const tick = () => {
      if (g.y < SCROLL_ZONE_PX) window.scrollBy(0, -SCROLL_STEP_PX);
      else if (g.y > window.innerHeight - SCROLL_ZONE_PX) window.scrollBy(0, SCROLL_STEP_PX);
      const to = target(g);
      setDrag((old) => (old?.to === to ? old : { id: g.id, to }));
      follow();
      frame = requestAnimationFrame(tick);
    };

    const on = <K extends keyof WindowEventMap>(type: K, run: (event: WindowEventMap[K]) => void) =>
      window.addEventListener(type, run, { signal: off.signal });
    on('pointermove', (event) => {
      if (event.pointerId !== e.pointerId) return;
      g.x = event.clientX;
      g.y = event.clientY;
      if (g.phase === 'drag' || Math.hypot(g.x - g.startX, g.y - g.startY) < SLOP_PX) return;
      if (g.phase === 'press' && !g.mouse) return end(); // đang cuộn trang
      g.phase = 'drag';
      tick();
    });
    on('pointerup', (event) => {
      if (event.pointerId !== e.pointerId) return;
      const { phase } = g;
      const to = phase === 'drag' ? target(g) : 0;
      end();
      if (phase === 'press') return;
      swallowClick.current = true;
      setTimeout(() => (swallowClick.current = false), 100);
      if (phase === 'held') onMenu(g.id, g.x, g.y);
      else if (ids.indexOf(g.id) !== to) {
        setDropped({ id: g.id, to, before: key });
        void onMove(g.id, to).catch(() => setDropped(null));
      }
    });
    on('pointercancel', end);
    on('blur', end);
    on('keydown', (event) => event.key === 'Escape' && end());
  }

  function onContextMenu(e: MouseEvent): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('li[data-id]');
    if (!el) return;
    e.preventDefault();
    // Android cũng gửi sự kiện này khi nhấn giữ; ở đó menu chỉ mở lúc thả tay.
    if (gesture.current && !gesture.current.mouse) return;
    stop.current();
    const box = el.getBoundingClientRect();
    // Mở bằng phím menu thì không có vị trí con trỏ.
    const fromKeyboard = e.clientX === 0 && e.clientY === 0;
    onMenu(el.dataset.id!, fromKeyboard ? box.left : e.clientX, fromKeyboard ? box.top : e.clientY);
  }

  function onClickCapture(e: MouseEvent): void {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  const change = drag ?? dropped;
  const order = change && moved(ids, change.id, change.to);
  return {
    listProps: { ref: list, onPointerDown, onContextMenu, onClickCapture },
    itemProps: (id: string) => ({
      'data-id': id,
      style: order ? { order: order.indexOf(id) } : undefined,
      className: drag?.id === id ? 'dragging' : held === id ? 'held' : undefined,
    }),
  };
}
