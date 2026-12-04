import { toLocalDate } from './local-date';
import type { HealthWeek } from './types';

// Latest local date holding any value; YYYY-MM-DD sorts as text.
export function lastDataDate({ days, workouts, sleep }: HealthWeek): string | null {
  const dates = [
    ...days.filter((day) => day.steps !== null || day.heart !== null).map((day) => day.date),
    ...workouts.map((workout) => workout.date),
    ...(sleep ? [toLocalDate(new Date(sleep.end))] : []),
  ];
  return dates.sort().at(-1) ?? null;
}
