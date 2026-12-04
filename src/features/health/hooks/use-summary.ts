import { useQuery, useQueryClient } from '@tanstack/react-query';

import { HealthSourceError, type HealthRepository } from '../data/health-repository';
import { useHealthRepository } from '../data/repository-context';
import type { TodaySummary } from '../types';

export type NotReadyState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error'; message: string; retry(): void }
  | { status: 'permissionDenied'; request(): void; openSettings?(): void };

export type SummaryState = NotReadyState | { status: 'ready'; data: TodaySummary };

// Raw error text is never shown or logged (D8).
export function toErrorMessage(error: unknown): string {
  if (error instanceof HealthSourceError) return error.message;
  return 'Something went wrong while reading your data. Nothing was changed. Try again.';
}

export function useRefreshSummary(): () => void {
  const queryClient = useQueryClient();
  return () => void queryClient.resetQueries({ queryKey: ['health'] });
}

// A failed open reads again, so the screen shows why (f1 u2).
export function settingsAction(repository: HealthRepository, refresh: () => void): { openSettings?(): void } {
  if (!repository.openSettings) return {};
  const open = async () => {
    try {
      await repository.openSettings?.(); // await also accepts a stub that returns nothing
    } catch {
      refresh();
    }
  };
  return { openSettings: () => void open() };
}

export function useSummary(): SummaryState {
  const repository = useHealthRepository();
  const refresh = useRefreshSummary();
  const query = useQuery({
    queryKey: ['health', 'today'],
    queryFn: () => repository.getTodaySummary(),
    retry: false,
  });

  if (query.status === 'pending') return { status: 'loading' };
  if (query.status === 'error') {
    return { status: 'error', message: toErrorMessage(query.error), retry: () => void query.refetch() };
  }

  const result = query.data;
  switch (result.status) {
    case 'ok':
      return { status: 'ready', data: result.data };
    case 'empty':
      return { status: 'empty' };
    case 'permissionDenied':
      return {
        status: 'permissionDenied',
        request: () => void repository.requestPermissions().then(refresh, refresh),
        ...settingsAction(repository, refresh),
      };
  }
}
