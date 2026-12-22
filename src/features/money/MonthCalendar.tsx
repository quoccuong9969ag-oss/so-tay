import type { MonthSummary } from '../../data/types';
import { formatDate, monthWeeks, todayLocal } from '../../lib/dates';
import { formatShort, formatVnd } from '../../lib/money';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

interface Props {
  summary: MonthSummary;
  selected: string | null;
  onSelect: (date: string) => void;
}

export function MonthCalendar({ summary, selected, onSelect }: Props) {
  const today = todayLocal();
  const cell = (date: string) => {
    const day = summary.days.find((d) => d.date === date);
    const spoken = [
      day?.income && `thu ${formatVnd(day.income)}`,
      day?.expense && `chi ${formatVnd(day.expense)}`,
    ].filter(Boolean);
    return (
      <button
        type="button"
        aria-label={`${formatDate(date)}: ${spoken.join(', ') || 'chưa có khoản nào'}`}
        aria-pressed={date === selected}
        aria-current={date === today ? 'date' : undefined}
        onClick={() => onSelect(date)}
      >
        <span className="number">{Number(date.slice(8))}</span>
        {!!day?.income && <span className="income">+{formatShort(day.income)}</span>}
        {!!day?.expense && <span className="expense">-{formatShort(day.expense)}</span>}
      </button>
    );
  };

  return (
    <table className="calendar">
      <thead>
        <tr>
          {WEEKDAYS.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {monthWeeks(summary.month).map((week, i) => (
          <tr key={i}>
            {week.map((date, j) => (
              <td key={j}>{date && cell(date)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
