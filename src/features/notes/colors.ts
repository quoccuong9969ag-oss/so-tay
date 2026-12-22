import type { CSSProperties } from 'react';

/** `key` được lưu trong dữ liệu: có thể thêm màu, không đổi hay bỏ key cũ. */
export const NOTE_COLORS = [
  { key: 'none', name: 'Không màu', light: '#ffffff', dark: '#292524' },
  { key: 'coral', name: 'San hô', light: '#ffe4e0', dark: '#5a2320' },
  { key: 'peach', name: 'Đào', light: '#ffedd5', dark: '#54290f' },
  { key: 'sand', name: 'Vàng', light: '#fef3c7', dark: '#453205' },
  { key: 'mint', name: 'Bạc hà', light: '#dcfce7', dark: '#133d26' },
  { key: 'teal', name: 'Xanh ngọc', light: '#d5f5f0', dark: '#123c3a' },
  { key: 'sky', name: 'Xanh trời', light: '#dff2fe', dark: '#12384f' },
  { key: 'lavender', name: 'Tím', light: '#ede9fe', dark: '#382a5e' },
  { key: 'pink', name: 'Hồng', light: '#fce7f3', dark: '#551f3e' },
  { key: 'stone', name: 'Xám', light: '#ecebe9', dark: '#3b3734' },
] as const;

/** Màu lạ (do bản app mới hơn thêm) thì hiện như không màu. */
export function noteStyle(key: string): CSSProperties {
  const { light, dark } = NOTE_COLORS.find((c) => c.key === key) ?? NOTE_COLORS[0];
  return { background: `light-dark(${light}, ${dark})` };
}
