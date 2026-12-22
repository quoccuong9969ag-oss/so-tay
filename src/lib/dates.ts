const pad = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" theo giờ của máy. Không dùng toISOString() vì nó trả ngày theo giờ UTC. */
export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "2026-12-22" -> "2026-12" */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

function splitMonth(month: string): [year: number, month: number] {
  return [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
}

export function addMonths(month: string, n: number): string {
  const [y, m] = splitMonth(month);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

/** Ngày đầu và ngày cuối của tháng, gồm cả hai. */
export function monthRange(month: string): [string, string] {
  const [y, m] = splitMonth(month);
  const lastDay = new Date(y, m, 0).getDate();
  return [`${month}-01`, `${month}-${pad(lastDay)}`];
}

/** "2026-12-22" -> "22/12/2026" */
export function formatDate(date: string): string {
  return date.split('-').reverse().join('/');
}

/** Mili giây -> "14:32 22/12/2026" theo giờ của máy. */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${formatDate(todayLocal(d))}`;
}

/** "2026-12" -> "Tháng 12/2026" */
export function formatMonth(month: string): string {
  const [y, m] = splitMonth(month);
  return `Tháng ${m}/${y}`;
}

/** "2026-12-22" -> "T3 22/12" */
export function formatDay(date: string): string {
  const [y, m] = splitMonth(date);
  const weekday = new Date(y, m - 1, Number(date.slice(8))).getDay();
  return `${weekday === 0 ? 'CN' : `T${weekday + 1}`} ${date.slice(8)}/${date.slice(5, 7)}`;
}

/** Các tuần của tháng, bắt đầu từ thứ Hai. Ô không thuộc tháng là null. */
export function monthWeeks(month: string): (string | null)[][] {
  const [y, m] = splitMonth(month);
  const blanks = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const lastDay = new Date(y, m, 0).getDate();
  return Array.from({ length: Math.ceil((blanks + lastDay) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, i) => {
      const day = week * 7 + i - blanks + 1;
      return day >= 1 && day <= lastDay ? `${month}-${pad(day)}` : null;
    }),
  );
}
