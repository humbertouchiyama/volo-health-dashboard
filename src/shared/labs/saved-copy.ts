import { formatDayMonth, toLocalDate } from '@/shared/health/local-date';
import { clockTime } from '@/shared/ui/format';

import type { LabsSnapshot, LocalDate } from './types';

export function savedCopyLabel(snapshot: LabsSnapshot, today: LocalDate): string | undefined {
  if (snapshot.source !== 'cache') return undefined;
  const day = toLocalDate(new Date(snapshot.savedAt));
  const when = day < today ? `on ${formatDayMonth(day)}` : `at ${clockTime(snapshot.savedAt)}`;
  return `${snapshot.reason === 'offline' ? 'Offline' : "Couldn't update"} · showing what was saved ${when}`;
}
