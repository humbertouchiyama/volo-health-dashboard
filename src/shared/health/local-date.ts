const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

export function toLocalDate(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Parsed from parts: new Date('YYYY-MM-DD') would be UTC.
export function parseLocalDate(date: string): [year: number, monthIndex: number, day: number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match) {
    const parts: [number, number, number] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
    if (toLocalDate(new Date(...parts, 12)) === date) return parts;
  }
  throw new Error('Expected a local date as YYYY-MM-DD.');
}

export function weekday(date: string): string {
  return WEEKDAYS[new Date(...parseLocalDate(date)).getDay()];
}

export function monthShort(date: string): string {
  return MONTHS[parseLocalDate(date)[1]];
}

export function formatDayMonth(date: string): string {
  return `${monthShort(date)} ${parseLocalDate(date)[2]}`;
}

export const formatWeekdayDate = (date: string) => `${weekday(date)}, ${formatDayMonth(date)}`;

export function monthName(date: string): string {
  return MONTH_NAMES[parseLocalDate(date)[1]];
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parseLocalDate(date);
  return toLocalDate(new Date(y, m, d + days, 12));
}

export function assertDayCount(days: number): void {
  if (!Number.isInteger(days) || days < 1) throw new Error('Expected a whole number of days, 1 or more.');
}
