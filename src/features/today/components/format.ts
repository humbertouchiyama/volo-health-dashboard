import { formatDayMonth, formatWeekdayDate, toLocalDate } from '@/shared/health/local-date';
import { clockTime } from '@/shared/ui/format';

export { clockTime, DASH, hoursMinutes, orDash, thousands } from '@/shared/ui/format';

export const introDate = (today: string, drawnOn: string) => `${formatWeekdayDate(today)} · Test of ${formatDayMonth(drawnOn)}`;

export function savedTime(instant: string, today: string): string {
  const day = toLocalDate(new Date(instant));
  return day < today ? `${formatDayMonth(day)}, ${clockTime(instant)}` : clockTime(instant);
}
