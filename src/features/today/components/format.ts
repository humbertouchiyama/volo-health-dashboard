import { formatDayMonth, toLocalDate, weekday } from '@/shared/health/local-date';
import { clockTime } from '@/shared/ui/format';

export { clockTime, DASH, hoursMinutes, orDash, thousands } from '@/shared/ui/format';

export const introDate = (today: string, drawnOn: string) => `${weekday(today)} ${formatDayMonth(today)} · Test of ${formatDayMonth(drawnOn)}`;

export function savedTime(instant: string, today: string): string {
  const day = toLocalDate(new Date(instant));
  return day < today ? `${formatDayMonth(day)} ${clockTime(instant)}` : clockTime(instant);
}
