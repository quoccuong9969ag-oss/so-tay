const MAX_VND = 999_999_999_999;
const SHORT = /^(\d+)(?:[.,](\d+))?\s*(k|tr)(\d{0,3})$/;
const PLAIN = /^(?:\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+)$/;

/**
 * Đọc số tiền gõ tay: "45k", "1tr2", "1,5tr", "1.500.000".
 * Trả về null nếu không hiểu, <= 0 hoặc quá lớn.
 */
export function parseVnd(input: string): number | null {
  const digits = toDigits(input.trim().toLowerCase());
  if (digits === null) return null;
  const amount = Number(digits);
  return amount > 0 && amount <= MAX_VND ? amount : null;
}

// Ghép chuỗi chữ số thay vì nhân số thực, để 1,1tr không thành 1100000.0000000001.
function toDigits(s: string): string | null {
  if (PLAIN.test(s)) return s.replace(/[.,]/g, '');

  const m = SHORT.exec(s);
  if (!m) return null;
  const [, whole = '', fraction = '', unit, tail = ''] = m;
  if (fraction && tail) return null;

  const zeros = unit === 'tr' ? 6 : 3;
  // "1tr2" là 1 triệu 200 nghìn: phần sau đơn vị cũng là phần thập phân của đơn vị đó.
  const decimals = (fraction || tail).replace(/0+$/, '');
  return decimals.length > zeros ? null : whole + decimals.padEnd(zeros, '0');
}

/** 1500000 -> "1.500.000 ₫", với dấu cách thường. */
export function formatVnd(amount: number): string {
  return `${String(amount).replace(/\B(?=(\d{3})+$)/g, '.')} ₫`;
}

const UNITS: [size: number, name: string, decimals: number][] = [
  [1e9, 'tỷ', 2],
  [1e6, 'tr', 2],
  [1e3, 'k', 1],
];

/** Rút gọn và làm tròn cho ô nhỏ: 1234567 -> "1,23tr". Nơi dùng phải có chỗ xem số đầy đủ. */
export function formatShort(amount: number): string {
  for (const [size, name, decimals] of UNITS) {
    // Từ ba chữ số trở lên thì bỏ phần lẻ, để vừa một ô lịch trên điện thoại.
    const value = Number((amount / size).toFixed(amount >= 100 * size ? 0 : decimals));
    if (value >= 1) return `${String(value).replace('.', ',')}${name}`;
  }
  return String(amount);
}
