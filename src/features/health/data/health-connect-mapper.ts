import type { AggregationGroupResult } from 'react-native-health-connect';

import type { StepsDay } from '../types';

export type StepDay = StepsDay & { hasData: boolean };

// Bucket startTime is device-local and zone-less (2026-12-03T00:00).
export function toStepDays(groups: AggregationGroupResult<'Steps'>[], dates: string[]): StepDay[] {
  const byDate = new Map(groups.map((group) => [group.startTime.slice(0, 10), group.result]));
  return dates.map((date) => {
    const result = byDate.get(date);
    const hasData = result !== undefined && result.dataOrigins.length > 0;
    return { date, count: result ? Math.round(result.COUNT_TOTAL ?? 0) : 0, hasData };
  });
}
