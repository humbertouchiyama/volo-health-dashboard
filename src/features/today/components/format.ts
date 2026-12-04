import { formatDayMonth, parseLocalDate, toLocalDate, weekday } from '@/shared/health/local-date';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const DASH = '—';

const pad = (value: number) => String(value).padStart(2, '0');

export const thousands = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const hoursMinutes = (minutes: number) => `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;

export const orDash = (value: number | null, format: (value: number) => string = String) => (value === null ? DASH : format(value));

export const monthName = (date: string) => MONTHS[parseLocalDate(date)[1]];

export const introDate = (today: string, drawnOn: string) => `${weekday(today)} ${formatDayMonth(today)} · Test of ${formatDayMonth(drawnOn)}`;

// Instants read as local wall time.
export function clockTime(instant: string): string {
  const date = new Date(instant);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function savedTime(instant: string, today: string): string {
  const day = toLocalDate(new Date(instant));
  return day < today ? `${formatDayMonth(day)} ${clockTime(instant)}` : clockTime(instant);
}
