import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { useHealthRepository } from './repository-context';
import type { HealthWeekResult } from './types';

export const HEALTH_WEEK_KEY = ['health', 'week'] as const;

// One cache entry for Today and Activity; age is labs chronologicalAge ?? null. No retry (AC 10).
export function useHealthWeek(age: number | null, options: { enabled?: boolean } = {}): UseQueryResult<HealthWeekResult> {
  const repository = useHealthRepository();
  return useQuery({
    queryKey: [...HEALTH_WEEK_KEY, age],
    queryFn: () => repository.getWeek({ age }),
    retry: false,
    enabled: options.enabled ?? true,
  });
}
