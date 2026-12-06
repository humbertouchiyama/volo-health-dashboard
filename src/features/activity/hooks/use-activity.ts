import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { HealthSourceError } from '@/shared/health/health-repository';
import { weekday } from '@/shared/health/local-date';
import { useHealthRepository } from '@/shared/health/repository-context';
import type { HealthDataType, HealthWeek, SleepSession, Workout, WorkoutKind } from '@/shared/health/types';
import { HEALTH_WEEK_KEY, useHealthWeek } from '@/shared/health/use-health-week';
import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import type { AreaId, LabsReport, LabsSnapshot, ScoreStatus } from '@/shared/labs/types';
import { clockTime, DASH, hoursMinutes, orDash, thousands } from '@/shared/ui/format';

export type Tone = 'poor' | 'marginal' | 'muted';
type PlanId = 'zone2' | 'strength' | 'intervals';
export type PlanTargets = {
  stepsGoal: number;
  restingReference: number;
  plan: { id: PlanId; name: string; goal: number; areas: { name: string; tone: Tone }[] }[];
  metricLinks: Record<'steps' | 'heart' | 'sleep', string[]>; // area names
};
export type ActivityInput = { week: HealthWeek; granted: HealthDataType[]; targets: PlanTargets | null };
export type Metric = { kicker: string; big: string; unit: string; link: string; linked: boolean; sub: string };
export type SleepRow = 'awake' | 'rem' | 'light' | 'deep';
export type ActivityView = {
  letters: string[];
  plan: { id: string; name: string; hint: string; forLabel: string; tone: Tone; filled: boolean[]; done: string; goal: string; dates: string[]; met: boolean }[] | null;
  steps: Metric & { values: (number | null)[]; goal: number | null };
  heart: Metric & { days: { low: number | null; high: number | null; resting: number | null }[]; reference: number | null };
  sleep: Metric & { segments: { row: SleepRow; from: number; to: number }[]; axis: [string, string, string] | null };
  sessions: { id: string; day: string; name: string; meta: string; tag: string | null; tone: Tone }[];
  noSleep: { types: number; detail: string } | null; // steps arrive, no sleep all week
};
export type ActivityState =
  | { status: 'loading' }
  | { status: 'error'; message: string; retry(): void }
  | {
      status: 'empty' | 'ready';
      view: ActivityView;
      syncedAt: number;
      nothingSeen: boolean; // the week read came back empty
      refresh(): void;
      refreshing: boolean;
    };

const GRANTED_KEY = ['health', 'granted'] as const;
const READ_FAILED_COPY = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const MINUTE_MS = 60_000;
const ZONE2_DAY_MINUTES = 10;
const PLAN_HINTS: Record<PlanId, string> = {
  zone2: 'Easy pace, you can still talk',
  strength: 'Any full-body session',
  intervals: 'Short hard efforts with rests',
};
const KIND_NAMES: Record<WorkoutKind, string> = {
  run: 'Run',
  ride: 'Ride',
  walk: 'Walk',
  hike: 'Hike',
  swim: 'Swim',
  strength: 'Strength',
  interval: 'Intervals',
  yoga: 'Yoga',
  other: 'Workout',
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const present = (values: (number | null)[]) => values.flatMap((value) => (value === null ? [] : [value]));

function planRows({ week, granted, targets }: ActivityInput): ActivityView['plan'] {
  if (!targets) return null;
  return targets.plan.map(({ id, name, goal, areas }) => {
    const tone: Tone = areas.some((a) => a.tone === 'poor') ? 'poor' : areas.some((a) => a.tone === 'marginal') ? 'marginal' : 'muted';
    const row = { id, name, hint: PLAN_HINTS[id], tone, forLabel: `FOR ${areas.map((a) => a.name.toUpperCase()).join(' · ')}`, dates: week.days.map((day) => day.date) };
    if (id === 'zone2') {
      const minutes = present(week.days.map((day) => day.zone2Minutes));
      const total = minutes.length ? sum(minutes) : null;
      return {
        ...row,
        filled: week.days.map((day) => (day.zone2Minutes ?? 0) >= ZONE2_DAY_MINUTES),
        done: total === null ? DASH : String(total),
        goal: `${goal} min`,
        met: total !== null && total >= goal,
      };
    }
    const kind: WorkoutKind = id === 'strength' ? 'strength' : 'interval';
    const known = granted.includes('workouts');
    const perDay = week.days.map((day) => (known ? week.workouts.filter((w) => w.kind === kind && w.date === day.date).length : 0));
    const total = known ? sum(perDay) : null;
    return {
      ...row,
      filled: perDay.map((count) => count > 0),
      done: total === null ? DASH : String(total),
      goal: `${goal} ${goal === 1 ? 'session' : 'sessions'}`,
      met: total !== null && total >= goal,
    };
  });
}

function metricLink(targets: PlanTargets | null, metric: keyof PlanTargets['metricLinks']): { link: string; linked: boolean } {
  if (!targets) return { link: '', linked: false };
  const areas = targets.metricLinks[metric];
  if (areas.length === 0) return { link: 'NOT USED IN YOUR SCORES', linked: false };
  return { link: `LINKED TO ${areas.map((name) => name.toUpperCase()).join(' · ')}`, linked: true };
}

function stepsMetric({ week, targets }: ActivityInput): ActivityView['steps'] {
  const values = week.days.map((day) => day.steps);
  const known = present(values);
  const goal = targets?.stepsGoal ?? null;
  let sub = 'No steps in the last 7 days';
  if (known.length) {
    sub = `7-day average ${thousands(Math.round(sum(known) / known.length))}`;
    if (goal !== null) sub += ` · ${known.filter((v) => v > goal).length} of ${known.length} ${known.length === 1 ? 'day' : 'days'} over goal`;
  }
  return {
    kicker: 'STEPS TODAY',
    big: orDash(values.at(-1) ?? null, thousands),
    unit: goal === null ? '' : `of ${thousands(goal)}`,
    ...metricLink(targets, 'steps'),
    sub,
    values,
    goal,
  };
}

function heartMetric({ week, targets }: ActivityInput): ActivityView['heart'] {
  const days = week.days.map(({ heart }) => ({
    low: heart?.lowBpm ?? null,
    high: heart?.highBpm ?? null,
    resting: heart?.restingBpm ?? null,
  }));
  const reference = targets?.restingReference ?? null;
  const sub = 'Bars show daily low to high · dot is resting';
  return {
    kicker: 'RESTING HEART RATE',
    big: orDash(days.at(-1)?.resting ?? null),
    unit: 'bpm',
    ...metricLink(targets, 'heart'),
    sub: reference === null ? sub : `${sub} · dashed line ${reference}`,
    days,
    reference,
  };
}

function sleepNight(sleep: SleepSession): Pick<ActivityView['sleep'], 'big' | 'sub' | 'segments' | 'axis'> {
  const start = Date.parse(sleep.start);
  const end = Date.parse(sleep.end);
  const length = end - start;
  const at = (instant: string) => Math.min(1, Math.max(0, (Date.parse(instant) - start) / length));
  const staged = sleep.stages.flatMap((stage) =>
    stage.kind === 'unknown' || length <= 0
      ? []
      : [{ row: stage.kind, from: at(stage.start), to: at(stage.end), ms: Date.parse(stage.end) - Date.parse(stage.start) }],
  );
  const total = (row: SleepRow) => hoursMinutes(Math.round(sum(staged.filter((s) => s.row === row).map((s) => s.ms)) / MINUTE_MS));
  return {
    big: hoursMinutes(Math.round(length / MINUTE_MS)),
    sub: staged.some((s) => s.row !== 'awake')
      ? `Deep ${total('deep')} · REM ${total('rem')} · Light ${total('light')} · Awake ${total('awake')}`
      : 'No stage detail from your device',
    segments: staged.map(({ row, from, to }) => ({ row, from, to })),
    axis: [clockTime(sleep.start), clockTime(new Date((start + end) / 2).toISOString()), clockTime(sleep.end)],
  };
}

function sleepMetric({ week, targets }: ActivityInput): ActivityView['sleep'] {
  const night = week.sleep ? sleepNight(week.sleep) : { big: DASH, sub: 'No sleep recorded last night', segments: [], axis: null };
  return { kicker: 'SLEEP LAST NIGHT', unit: 'h', ...metricLink(targets, 'sleep'), ...night };
}

function sessionMeta(w: Workout): string {
  const parts = [
    w.distanceMeters === null ? null : `${(w.distanceMeters / 1000).toFixed(1)} km`,
    `${w.minutes} min`,
    w.exerciseCount === null ? null : `${w.exerciseCount} ${w.exerciseCount === 1 ? 'exercise' : 'exercises'}`,
    w.avgBpm === null ? null : `avg ${Math.round(w.avgBpm)} bpm`,
    w.zone2Minutes !== null && w.zone2Minutes > 0 ? `${w.zone2Minutes} min in Zone 2` : null,
  ];
  return parts.filter((part) => part !== null).slice(0, 3).join(' · ');
}

function sessionTag(w: Workout, targets: PlanTargets | null): { tag: string | null; tone: Tone } {
  const id: PlanId | null =
    w.kind === 'strength' ? 'strength' : w.kind === 'interval' ? 'intervals' : (w.zone2Minutes ?? 0) > 0 ? 'zone2' : null;
  const area = targets?.plan.find((item) => item.id === id)?.areas[0];
  return area ? { tag: area.name.toUpperCase(), tone: area.tone } : { tag: null, tone: 'muted' };
}

function sessionRows({ week, targets }: ActivityInput): ActivityView['sessions'] {
  return [...week.workouts]
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
    .map((w) => ({
      id: w.id,
      day: w.date === week.today ? 'TODAY' : weekday(w.date).toUpperCase(),
      name: w.title ?? KIND_NAMES[w.kind],
      meta: sessionMeta(w),
      ...sessionTag(w, targets),
    }));
}

function noSleepState({ week, granted, targets }: ActivityInput): ActivityView['noSleep'] {
  if (week.sleepNights > 0 || week.days.every((day) => day.steps === null)) return null;
  const syncing = [
    'Steps',
    ...(granted.includes('workouts') ? ['workouts'] : []),
    ...(granted.includes('heartRate') && week.days.some((day) => day.heart !== null) ? ['heart rate'] : []),
  ];
  const listed = syncing.length === 1 ? syncing[0] : `${syncing.slice(0, -1).join(', ')} and ${syncing.at(-1)}`;
  const areas = targets?.metricLinks.sleep ?? [];
  const until = areas.length ? `Until then, ${areas.join(' and ')} insights use blood markers only. ` : '';
  return { types: syncing.length, detail: `${until}${listed} are still syncing.` };
}

export function buildActivityView(input: ActivityInput): ActivityView {
  return {
    letters: input.week.days.map((day) => weekday(day.date).charAt(0)),
    plan: planRows(input),
    steps: stepsMetric(input),
    heart: heartMetric(input),
    sleep: sleepMetric(input),
    sessions: sessionRows(input),
    noSleep: noSleepState(input),
  };
}

const toneOf = (status: ScoreStatus | undefined): Tone => (status === 'poor' || status === 'marginal' ? status : 'muted');

function toTargets({ areas, plan }: LabsReport): PlanTargets {
  const named = (ids: AreaId[]) =>
    ids.flatMap((id) => {
      const area = areas.find((a) => a.id === id);
      return area ? [{ name: area.name, tone: toneOf(area.status) }] : [];
    });
  const names = (ids: AreaId[]) => named(ids).map((a) => a.name);
  return {
    stepsGoal: plan.stepGoal,
    restingReference: plan.restingHrReference,
    plan: plan.items.map(({ id, name, goal, areas: ids }) => ({ id, name, goal, areas: named(ids) })),
    metricLinks: { steps: names(plan.metricLinks.steps), heart: names(plan.metricLinks.heart), sleep: names(plan.metricLinks.sleep) },
  };
}

const toPlan = ({ report }: LabsSnapshot) => ({ age: report.profile.chronologicalAge, targets: toTargets(report) });

export function useActivity(): ActivityState {
  const labsRepository = useLabsRepository();
  const healthRepository = useHealthRepository();
  const client = useQueryClient();
  // The cache entry holds the raw snapshot, shared with every labs screen.
  const labs = useQuery({ queryKey: LABS_QUERY_KEY, queryFn: () => labsRepository.getReport(), retry: false, select: toPlan });
  const week = useHealthWeek(labs.data?.age ?? null, { enabled: !labs.isPending, keepAcrossAges: true });
  const granted = useQuery({
    queryKey: GRANTED_KEY,
    queryFn: async () => {
      const access = await healthRepository.getAccess();
      return access.status === 'granted' ? access.types : [];
    },
    retry: false,
  });
  useRefreshOnReturn();

  // The last week read stands in when the read for another age fails.
  const [lastWeek, setLastWeek] = useState(week.data);
  if (week.data && week.data !== lastWeek) setLastWeek(week.data);
  const result = week.data ?? (week.isError && lastWeek?.status !== 'permissionDenied' ? lastWeek : undefined);
  if (result?.status === 'permissionDenied') {
    if (week.isFetching) return { status: 'loading' }; // a grant may have just come in
    return { status: 'error', message: READ_FAILED_COPY, retry: () => void client.resetQueries({ queryKey: ['health'] }) };
  }
  // Data on screen wins over a failed refetch.
  if (result && granted.data) {
    return {
      status: result.status === 'empty' ? 'empty' : 'ready',
      view: buildActivityView({ week: result.data, granted: granted.data, targets: labs.data?.targets ?? null }),
      syncedAt: week.dataUpdatedAt || Date.parse(result.data.readAt), // 0 while another age's week stands in
      nothingSeen: result.status === 'empty',
      refresh: () => void client.refetchQueries({ queryKey: ['health'] }),
      refreshing: week.isFetching,
    };
  }
  const failure = (!result && week.error) || (!granted.data && granted.error);
  if (!failure) return { status: 'loading' };
  return {
    status: 'error',
    message: failure instanceof HealthSourceError ? failure.message : READ_FAILED_COPY,
    retry: () => {
      void week.refetch();
      void granted.refetch();
    },
  };
}

function useRefreshOnReturn(): void {
  const client = useQueryClient();
  // A pending or failed read changes no data, and the sync age must still move on a return.
  const [, setReturns] = useState(0);
  const refresh = useCallback(() => {
    setReturns((count) => count + 1);
    const options = { cancelRefetch: false };
    void client.refetchQueries({ queryKey: HEALTH_WEEK_KEY, type: 'active' }, options);
    void client.refetchQueries({ queryKey: GRANTED_KEY }, options);
    void client.refetchQueries({ queryKey: LABS_QUERY_KEY }, options);
  }, [client]);
  useFocusEffect(refresh);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);
}
