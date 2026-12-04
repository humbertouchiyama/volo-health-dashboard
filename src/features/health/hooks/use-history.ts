import { useQuery, useQueryClient } from '@tanstack/react-query';

import { formatDayMonth, toLocalDate, weekday } from '../data/local-date';
import { useHealthRepository } from '../data/repository-context';
import type { StepsDay } from '../types';
import { toErrorMessage, useRefreshSummary } from './use-summary';

export type HistoryRow = { date: string; dayLabel: string; dateLabel: string; count: number; percent: number };

export type HistoryState =
  | { status: 'loading' }
  | { status: 'empty'; refresh(): void }
  | { status: 'error'; message: string; retry(): void }
  | { status: 'permissionDenied'; request(): void; openSettings?(): void }
  | { status: 'ready'; data: HistoryRow[] };

export function toHistoryRows(days: StepsDay[], today: string): HistoryRow[] {
  const best = days.reduce((top, day) => Math.max(top, day.count), 0);
  return [...days]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(({ date, count }) => ({
      date,
      dayLabel: date === today ? 'Today' : weekday(date),
      dateLabel: formatDayMonth(date),
      count,
      percent: best === 0 ? 0 : Math.round((count / best) * 100),
    }));
}

export function useHistory(): HistoryState {
  // The React Compiler would cache today's date for the life of the screen.
  'use no memo';
  const repository = useHealthRepository();
  const queryClient = useQueryClient();
  // Resets every health query, so the summary reads again too.
  const refreshAll = useRefreshSummary();
  const today = toLocalDate(new Date());
  const query = useQuery({
    queryKey: ['health', 'history', today],
    queryFn: () => repository.getStepsHistory(7),
    retry: false,
  });
  const refresh = () => void queryClient.resetQueries({ queryKey: ['health', 'history'] });

  if (query.status === 'pending') return { status: 'loading' };
  if (query.status === 'error') {
    return { status: 'error', message: toErrorMessage(query.error), retry: () => void query.refetch() };
  }

  const result = query.data;
  switch (result.status) {
    case 'ok':
      return result.data.length === 0
        ? { status: 'empty', refresh }
        : { status: 'ready', data: toHistoryRows(result.data, today) };
    case 'empty':
      return { status: 'empty', refresh };
    case 'permissionDenied':
      return {
        status: 'permissionDenied',
        request: () => void repository.requestPermissions().then(refreshAll, refreshAll),
        ...(repository.openSettings && { openSettings: repository.openSettings.bind(repository) }),
      };
  }
}
