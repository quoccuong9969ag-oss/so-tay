/** Chữ thường, bỏ dấu tiếng Việt, đ -> d. Dùng để tìm kiếm. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');
}
