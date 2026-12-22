/** Chữ thường, bỏ dấu tiếng Việt, đ -> d. Dùng để tìm kiếm. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');
}

/** Các địa chỉ http(s) có trong đoạn chữ, không lặp. */
export function findLinks(s: string): string[] {
  const found = s.match(/https?:\/\/[^\s<>"]+/gi) ?? [];
  // Dấu câu ở cuối thường thuộc về câu văn, không thuộc địa chỉ.
  return [...new Set(found.map((url) => url.replace(/[.,;:!?)\]}'’”]+$/, '')))].filter((url) =>
    URL.canParse(url),
  );
}
