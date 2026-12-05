import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { HealthSourceError } from '@/shared/health/health-repository';
import { toLocalDate } from '@/shared/health/local-date';
import type { HealthWeekResult } from '@/shared/health/types';
import { HEALTH_WEEK_KEY, useHealthWeek } from '@/shared/health/use-health-week';
import type { BlockedKind } from '@/shared/health-blocked/use-health-access';
import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import { savedCopyLabel } from '@/shared/labs/saved-copy';
import type { LabsReport } from '@/shared/labs/types';

export type TodayActivity = {
  // null = no value; 0 is a value
  steps: number | null;
  zone2Today: number | null;
  zone2Week: number | null;
  sleepMinutes: number | null;
  restingBpm: number | null;
};
export type ActivityGap = BlockedKind | 'failed'; // why there are no activity values
export type TodayModel = { date: string; report: LabsReport; activity: TodayActivity; gap: ActivityGap | null };
export type TodayState =
  | { status: 'loading' }
  | { status: 'empty'; retry(): void }
  | { status: 'error'; retry(): void }
  | { status: 'offline'; model: TodayModel; savedAt: string; activityReadAt: string | null; retry(): void } // ISO instants
  | { status: 'ready'; model: TodayModel; saved?: { label: string; retry(): void } }; // saved: the labs server failed

export function toActivity(result: HealthWeekResult | undefined): TodayActivity {
  const data = result && result.status !== 'permissionDenied' ? result.data : null;
  const day = data?.days.at(-1);
  const zone2 = data?.days.flatMap((d) => (d.zone2Minutes === null ? [] : [d.zone2Minutes])) ?? [];
  return {
    steps: day?.steps ?? null,
    zone2Today: day?.zone2Minutes ?? null,
    zone2Week: zone2.length ? zone2.reduce((sum, minutes) => sum + minutes, 0) : null,
    sleepMinutes: data?.sleep?.minutes ?? null,
    restingBpm: day?.heart?.restingBpm ?? null,
  };
}

// An answer wins over a later error: the kept read stays on screen.
function activityGap(result: HealthWeekResult | undefined, error: Error | null): ActivityGap | null {
  if (result) return result.status === 'permissionDenied' ? 'denied' : null;
  if (!error) return null;
  if (!(error instanceof HealthSourceError)) return 'failed';
  return error.reason === 'unsupported' ? 'unsupported' : 'notInstalled';
}

export function useToday(): TodayState {
  // The compiler would freeze the device date read below.
  'use no memo';
  const repository = useLabsRepository();
  const labs = useQuery({ queryKey: LABS_QUERY_KEY, queryFn: () => repository.getReport(), retry: false });
  const snapshot = labs.data;
  const health = useHealthWeek(snapshot?.report.profile.chronologicalAge ?? null, { enabled: !labs.isPending });
  const refresh = useRefresh();
  const retry = useCallback(() => refresh(true), [refresh]);
  // A new date alone must re-render: unchanged data after a return does not.
  const [, setDay] = useState(() => toLocalDate(new Date()));
  useFocusEffect(
    useCallback(() => {
      const comeBack = () => {
        setDay(toLocalDate(new Date()));
        refresh(false);
      };
      comeBack();
      // A new day or new data may have come while the app was away.
      const subscription = AppState.addEventListener('change', (next) => next === 'active' && comeBack());
      return () => subscription.remove();
    }, [refresh]),
  );

  if (!snapshot) return labs.isPending ? { status: 'loading' } : { status: 'error', retry };
  if (snapshot.report.tests.length === 0) return { status: 'empty', retry };

  const result = health.data;
  const data = result && result.status !== 'permissionDenied' ? result.data : null;
  const activity = toActivity(result);
  const gap = activityGap(result, health.error);
  const model = { date: data?.today ?? toLocalDate(new Date()), report: snapshot.report, activity, gap };
  if (snapshot.source !== 'cache' || snapshot.reason !== 'offline') {
    const label = savedCopyLabel(snapshot, toLocalDate(new Date()));
    return { status: 'ready', model, ...(label && { saved: { label, retry } }) };
  }
  const read = Object.values(activity).some((value) => value !== null);
  return { status: 'offline', model, savedAt: snapshot.savedAt, activityReadAt: read ? (data?.readAt ?? null) : null, retry };
}

// Reads the cache, not hook state, so the focus callback stays stable and cannot loop.
function useRefresh(): (cancelRefetch: boolean) => void {
  const client = useQueryClient();
  return useCallback(
    (cancelRefetch: boolean) => {
      const settled = client.getQueryState(LABS_QUERY_KEY)?.status !== 'pending';
      void client.refetchQueries({ queryKey: LABS_QUERY_KEY }, { cancelRefetch });
      if (settled) void client.refetchQueries({ queryKey: HEALTH_WEEK_KEY, type: 'active' }, { cancelRefetch });
    },
    [client],
  );
}
