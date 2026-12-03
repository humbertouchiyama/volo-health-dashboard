import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { HealthRepository } from '../data/health-repository';
import { toLocalDate } from '../data/local-date';
import { useHealthRepository } from '../data/repository-context';
import type { HeartRateSample, RepositoryResult, SleepSession, StepsDay } from '../types';
import { toErrorMessage, useRefreshSummary, type NotReadyState } from './use-summary';

const METRICS = ['steps', 'heart-rate', 'sleep'] as const;

export type DetailMetric = (typeof METRICS)[number];

export type DetailData =
  | { metric: 'steps'; today: string; days: StepsDay[] }
  | { metric: 'heart-rate'; samples: HeartRateSample[] }
  | { metric: 'sleep'; session: SleepSession };

export type DetailState = NotReadyState | { status: 'ready'; data: DetailData };

export function isDetailMetric(value: unknown): value is DetailMetric {
  return METRICS.some((metric) => metric === value);
}

export function useRefreshDetail(metric: DetailMetric): () => void {
  const queryClient = useQueryClient();
  return () => void queryClient.resetQueries({ queryKey: ['health', 'detail', metric] });
}

export function useDetail(metric: DetailMetric): DetailState {
  // The React Compiler would cache today's date for the life of the screen.
  'use no memo';
  const repository = useHealthRepository();
  // Resets every health query, so the summary reads again too.
  const refreshAll = useRefreshSummary();
  const today = toLocalDate(new Date());
  const query = useQuery({
    queryKey: ['health', 'detail', metric, today],
    queryFn: () => readDetail(repository, metric, today),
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
        request: () => void repository.requestPermissions().then(refreshAll, refreshAll),
        ...(repository.openSettings && { openSettings: repository.openSettings.bind(repository) }),
      };
  }
}

async function readDetail(
  repository: HealthRepository,
  metric: DetailMetric,
  today: string,
): Promise<RepositoryResult<DetailData>> {
  switch (metric) {
    case 'steps':
      return toDetail(await repository.getStepsHistory(7), (days) =>
        days.length === 0 ? null : { metric, today, days },
      );
    case 'heart-rate':
      return toDetail(await repository.getHeartRate(today), (samples) =>
        samples.length === 0 ? null : { metric, samples },
      );
    case 'sleep':
      return toDetail(await repository.getSleep(today), (session) => ({ metric, session }));
  }
}

// A null from build means there is nothing to show.
function toDetail<T>(result: RepositoryResult<T>, build: (data: T) => DetailData | null): RepositoryResult<DetailData> {
  if (result.status !== 'ok') return result;
  const data = build(result.data);
  return data === null ? { status: 'empty' } : { status: 'ok', data };
}
