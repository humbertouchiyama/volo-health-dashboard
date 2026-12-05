/** @jest-environment ./jest/time-zone-environment.js */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { AccessibilityInfo, AppState, Platform, StyleSheet, type AppStateStatus } from 'react-native';

import ActivityRoute from '@/app/(tabs)/activity';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthSourceError, type HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { HEALTH_DATA_TYPES, type HealthWeek, type HealthWeekResult, type SleepSession, type Workout } from '@/shared/health/types';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LABS_QUERY_KEY, LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import { LabsError, type LabsSnapshot } from '@/shared/labs/types';

import { buildActivityView, type ActivityInput, type PlanTargets } from '../../hooks/use-activity';
import { ActivityScreen, sourceLine } from '../activity-screen';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const TARGETS: PlanTargets = {
  stepsGoal: 8000,
  restingReference: 60,
  plan: [
    { id: 'zone2', name: 'Zone 2 cardio', goal: 150, areas: [{ name: 'Liver', tone: 'poor' }, { name: 'Metabolic', tone: 'muted' }] },
    { id: 'strength', name: 'Strength', goal: 2, areas: [{ name: 'Longevity', tone: 'muted' }, { name: 'Metabolic', tone: 'muted' }] },
    { id: 'intervals', name: 'Intervals', goal: 1, areas: [{ name: 'Heart', tone: 'muted' }, { name: 'Lung', tone: 'muted' }] },
  ],
  metricLinks: { steps: [], heart: ['Heart', 'Lung'], sleep: ['Brain'] },
};

async function week(scenario: 'ready' | 'empty' = 'ready'): Promise<HealthWeek> {
  const result: HealthWeekResult = await new FakeSource({ scenario }).getWeek({ age: 37 });
  if (result.status === 'permissionDenied') throw new Error('fixture');
  return result.data;
}

const view = (data: HealthWeek, over: Partial<ActivityInput> = {}) =>
  buildActivityView({ week: data, granted: [...HEALTH_DATA_TYPES], targets: TARGETS, ...over });

const filledDays = (filled: boolean[]) => filled.flatMap((on, i) => (on ? [i + 1] : []));
const noNaN = (value: unknown) => JSON.stringify(value, (_key, v) => (typeof v === 'number' && Number.isNaN(v) ? 'NaN' : v));
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m, d, h, min).toISOString();
const night = (start: string, end: string): SleepSession => ({ start, end, minutes: 0, stages: [{ kind: 'light', start, end }] });
const workout = (over: Partial<Workout>): Workout => ({
  id: 'w',
  kind: 'other',
  title: null,
  date: '2026-12-03',
  start: local(2026, 11, 3, 8),
  end: local(2026, 11, 3, 9),
  minutes: 60,
  distanceMeters: null,
  avgBpm: null,
  zone2Minutes: null,
  exerciseCount: null,
  ...over,
});

describe('buildActivityView with the design week', () => {
  test('AC 1 the plan shows letters, hints, filled days, totals, goals and the FOR lines', async () => {
    const built = view(await week());

    expect(built.letters).toEqual(['F', 'S', 'S', 'M', 'T', 'W', 'T']);
    expect(built.plan?.map((row) => [row.name, row.done, row.goal, filledDays(row.filled), row.forLabel, row.tone])).toEqual([
      ['Zone 2 cardio', '95', '150 min', [1, 3, 7], 'FOR LIVER · METABOLIC', 'poor'],
      ['Strength', '1', '2 sessions', [5], 'FOR LONGEVITY · METABOLIC', 'muted'],
      ['Intervals', '0', '1 session', [], 'FOR HEART · LUNG', 'muted'],
    ]);
    expect(built.plan?.map((row) => row.hint)).toEqual([
      'Easy pace, you can still talk',
      'Any full-body session',
      'Short hard efforts with rests',
    ]);
  });

  test('AC 1 the session goal is singular only at 1, whatever the plan row', async () => {
    const [, strength, intervals] = TARGETS.plan;
    const targets = { ...TARGETS, plan: [{ ...strength, goal: 1 }, { ...intervals, goal: 3 }] };

    expect(view(await week(), { targets }).plan?.map((row) => row.goal)).toEqual(['1 session', '3 sessions']);
  });

  test('AC 1 a Marginal area colours the row unless another is Poor', async () => {
    const [zone2] = TARGETS.plan;
    const data = await week();
    const row = (areas: PlanTargets['plan'][number]['areas']) =>
      view(data, { targets: { ...TARGETS, plan: [{ ...zone2, areas }] } }).plan?.[0].tone;

    expect(row([{ name: 'Kidney', tone: 'marginal' }, { name: 'Heart', tone: 'muted' }])).toBe('marginal');
    expect(row([{ name: 'Kidney', tone: 'marginal' }, { name: 'Liver', tone: 'poor' }])).toBe('poor');
  });

  test('AC 2 steps today, the goal, the sub line and seven values', async () => {
    const { steps } = view(await week());

    expect(steps).toEqual({
      kicker: 'STEPS TODAY',
      big: '6,482',
      unit: 'of 8,000',
      link: 'NOT USED IN YOUR SCORES',
      linked: false,
      sub: '7-day average 8,319 · 4 of 7 days over goal',
      values: [9810, 12034, 4120, 8265, 10102, 7421, 6482],
      goal: 8000,
    });
  });

  test('AC 2 a day exactly on the goal is not over it, and days without data do not count', async () => {
    const data = await week();
    const days = data.days.map((day, i) => ({ ...day, steps: i === 0 ? 8000 : i === 1 ? 9000 : null }));

    expect(view({ ...data, days }).steps.sub).toBe('7-day average 8,500 · 1 of 2 days over goal');
  });

  test('AC 2 one day with data is singular', async () => {
    const data = await week();
    const days = data.days.map((day, i) => ({ ...day, steps: i === 0 ? 4321 : null }));

    expect(view({ ...data, days }).steps.sub).toBe('7-day average 4,321 · 0 of 1 day over goal');
  });

  test('AC 3 resting heart rate, its link and seven ranges', async () => {
    const { heart } = view(await week());

    expect(heart).toMatchObject({
      kicker: 'RESTING HEART RATE',
      big: '56',
      unit: 'bpm',
      link: 'LINKED TO HEART · LUNG',
      linked: true,
      sub: 'Bars show daily low to high · dot is resting · dashed line 60',
      reference: 60,
    });
    expect(heart.days).toHaveLength(7);
    expect(heart.days[0]).toEqual({ low: 53, high: 148, resting: 58 });
    expect(heart.days[6]).toEqual({ low: 53, high: 134, resting: 56 });
  });

  test('AC 4 sleep length, link, breakdown, segments and axis', async () => {
    const { sleep } = view(await week());

    expect(sleep).toMatchObject({
      kicker: 'SLEEP LAST NIGHT',
      big: '7:12',
      unit: 'h',
      link: 'LINKED TO BRAIN',
      linked: true,
      sub: 'Deep 1:35 · REM 1:35 · Light 3:27 · Awake 0:35',
      axis: ['10:48 PM', '2:24 AM', '6:00 AM'],
    });
    expect(sleep.segments).toHaveLength(15);
    expect(sleep.segments[0]).toEqual({ row: 'awake', from: 0, to: 8 / 432 });
    expect(sleep.segments[14]).toEqual({ row: 'awake', from: 417 / 432, to: 1 });
  });

  test('AC 4 unknown stages draw nothing and are not counted', async () => {
    const data = await week();
    const sleep = data.sleep as SleepSession;
    const unknown = { ...sleep, stages: sleep.stages.map((stage) => ({ ...stage, kind: 'unknown' as const })) };

    expect(view({ ...data, sleep: unknown }).sleep).toMatchObject({
      big: '7:12',
      sub: 'No stage detail from your device',
      segments: [],
    });
  });

  test('AC 4 a night with only awake stages has no breakdown of zeros', async () => {
    const data = await week();
    const sleep = data.sleep as SleepSession;
    const stages = sleep.stages.map((stage) => ({ ...stage, kind: stage.kind === 'awake' ? stage.kind : ('unknown' as const) }));

    expect(view({ ...data, sleep: { ...sleep, stages } }).sleep.sub).toBe('No stage detail from your device');
  });

  test('AC 5 sessions list day, name, meta and tag, newest first', async () => {
    const data = await week();
    const { sessions } = view({ ...data, workouts: [...data.workouts].reverse() });

    expect(sessions.map((s) => [s.day, s.name, s.meta, s.tag, s.tone])).toEqual([
      ['TODAY', 'Zone 2 ride', '45 min · avg 132 bpm · 22 min in Zone 2', 'LIVER', 'poor'],
      ['TUE', 'Strength, lower body', '50 min · 6 exercises', 'LONGEVITY', 'muted'],
      ['SUN', 'Easy run', '5.2 km · 31 min · avg 138 bpm', 'LIVER', 'poor'],
    ]);
  });

  test('AC 5 a session without a title is named by its kind, tagged only when it counts', async () => {
    const data = await week();
    const workouts = [
      workout({ id: 'a', kind: 'interval', zone2Minutes: 5 }),
      workout({ id: 'b', kind: 'yoga', start: local(2026, 11, 3, 7), zone2Minutes: 0 }),
      workout({ id: 'c', kind: 'other', start: local(2026, 11, 3, 6), minutes: 20, exerciseCount: 1 }),
    ];

    expect(view({ ...data, workouts }).sessions.map((s) => [s.name, s.meta, s.tag])).toEqual([
      ['Intervals', '60 min · 5 min in Zone 2', 'HEART'],
      ['Yoga', '60 min', null],
      ['Workout', '20 min · 1 exercise', null],
    ]);
  });
});

describe('buildActivityView with missing data', () => {
  test('AC 7 an empty week shows its own letters and dashes, never NaN', async () => {
    const built = view(await week('empty'));

    expect(built.letters).toEqual(['F', 'S', 'S', 'M', 'T', 'W', 'T']);
    expect([built.steps.big, built.heart.big, built.sleep.big, built.plan?.[0].done]).toEqual(['—', '—', '—', '—']);
    expect(built.steps.sub).toBe('No steps in the last 7 days');
    expect(built.steps.values).toEqual(Array(7).fill(null));
    expect(built.heart.days).toEqual(Array(7).fill({ low: null, high: null, resting: null }));
    expect(built.sleep).toMatchObject({ sub: 'No sleep recorded last night', segments: [], axis: null });
    expect(built.sessions).toEqual([]);
    expect(noNaN(built)).not.toContain('NaN');
  });

  test('AC 7 a missing steps today keeps the average of the other days', async () => {
    const data = await week();
    const days = data.days.map((day, i) => (i === 6 ? { ...day, steps: null } : day));
    const { steps } = view({ ...data, days });

    expect(steps.big).toBe('—');
    expect(steps.values[6]).toBeNull();
    expect(steps.sub).toBe('7-day average 8,625 · 4 of 6 days over goal');
  });

  test('AC 9 no heart-rate grant shows a dash for Zone 2 and no zone meta', async () => {
    const data = await week();
    const built = view(
      {
        ...data,
        days: data.days.map((day) => ({ ...day, zone2Minutes: null, heart: null })),
        workouts: data.workouts.map((w) => ({ ...w, zone2Minutes: null, avgBpm: null })),
      },
      { granted: ['steps', 'sleep', 'workouts', 'distance'] },
    );

    expect(built.plan?.[0]).toMatchObject({ done: '—', filled: Array(7).fill(false) });
    expect(built.plan?.[1].done).toBe('1');
    expect(built.sessions.map((s) => s.meta).join()).not.toContain('in Zone 2');
  });

  test('AC 9 without the workouts grant Strength and Intervals show a dash', async () => {
    const data = await week();
    const built = view({ ...data, workouts: [] }, { granted: ['steps', 'heartRate', 'sleep'] });

    expect(built.plan?.map((row) => row.done)).toEqual(['95', '—', '—']);
    expect(built.plan?.[1].filled).toEqual(Array(7).fill(false));
  });

  test('AC 11 without targets the plan, goal, reference, links and tags go; values stay', async () => {
    const built = view(await week(), { targets: null });

    expect(built.plan).toBeNull();
    expect(built.steps).toMatchObject({ big: '6,482', unit: '', goal: null, link: '', linked: false, sub: '7-day average 8,319' });
    expect(built.heart).toMatchObject({ big: '56', reference: null, link: '', linked: false, sub: 'Bars show daily low to high · dot is resting' });
    expect(built.sleep).toMatchObject({ big: '7:12', link: '', linked: false });
    expect(built.sessions.map((s) => s.tag)).toEqual([null, null, null]);
    expect(built.sessions).toHaveLength(3);
  });
});

describe('AC 14 dates and instants', () => {
  test('AC 14 day letters come from the date keys', async () => {
    const data = await week();
    const days = ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26', '2026-09-27'].map(
      (date, i) => ({ ...data.days[i], date }),
    );

    expect(view({ ...data, today: '2026-09-27', days }).letters).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  });

  test('AC 14 a workout starting 23:50 the day before is not today', async () => {
    const data = await week();
    const late = workout({ date: '2026-12-02', start: local(2026, 11, 2, 23, 50), end: local(2026, 11, 3, 0, 30), minutes: 40 });

    expect(view({ ...data, workouts: [late] }).sessions[0].day).toBe('WED');
  });

  test('AC 14 the night of 2 to 3 Dec shows local wall times', async () => {
    const data = await week();
    const { sleep } = view({ ...data, sleep: night(local(2026, 11, 2, 22, 48), local(2026, 11, 3, 6)) });

    expect(sleep.big).toBe('7:12');
    expect(sleep.axis).toEqual(['10:48 PM', '2:24 AM', '6:00 AM']);
  });

  describe.each([
    ['Pacific/Auckland', '6:12', '1:54 AM'],
    ['America/Sao_Paulo', '7:12', '2:24 AM'],
  ])('%s', (zone, big, middle) => {
    beforeAll(() => setTimeZone(zone));
    afterAll(() => setTimeZone(undefined));

    test('AC 14 the night of 26 to 27 Sep 2026 counts real time', async () => {
      const data = await week();
      const { sleep } = view({ ...data, sleep: night(local(2026, 8, 26, 22, 48), local(2026, 8, 27, 6)) });

      expect(sleep.big).toBe(big);
      expect(sleep.axis).toEqual(['10:48 PM', middle, '6:00 AM']);
    });
  });
});

const NOTE = 'Filled squares are days with a session.';
const FAILED = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const FOOTER = 'Plans are suggestions linked to your scores, not medical advice. Check with your doctor before changing how hard you train.';
const SNAPSHOT: LabsSnapshot = { source: 'network', report: FIXTURE, savedAt: '2026-12-03T10:00:00.000Z' };
const CACHED: LabsSnapshot = { ...SNAPSHOT, source: 'cache', reason: 'offline' };

const clients: QueryClient[] = [];
const appStateHandlers = new Set<(state: AppStateStatus) => void>();
let focus: () => void = () => {};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useFocusEffect).mockImplementation((effect) => {
    focus = () => void effect();
  });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    const listener = handler as (state: AppStateStatus) => void;
    appStateHandlers.add(listener);
    return { remove: () => void appStateHandlers.delete(listener) } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  appStateHandlers.clear();
  jest.restoreAllMocks();
});

// Overrides sit on a real FakeSource, so new interface members never break the stub.
const repo = (over: Partial<HealthRepository> = {}, scenario: 'ready' | 'empty' | 'permissionDenied' | 'notInstalled' = 'ready') =>
  Object.assign(new FakeSource({ scenario }), over);
const labsRepo = (getReport: LabsRepository['getReport'] = async () => SNAPSHOT): LabsRepository => ({ getReport: jest.fn(getReport) });
const failedLabs = async (): Promise<LabsSnapshot> => {
  throw new LabsError('offline');
};
const reads = () => jest.fn((o: { age: number | null }) => new FakeSource().getWeek(o));

async function mount(health: HealthRepository = repo(), labs: LabsRepository = labsRepo(), ui: ReactNode = <ActivityScreen />) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const view = await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={health}>
        <LabsRepositoryProvider repository={labs}>{ui}</LabsRepositoryProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return { client, view };
}

const tree = () => JSON.stringify(screen.toJSON());
const ready = () => screen.findByText('SESSIONS');
const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const drawn = (id: string) => screen.queryAllByTestId(id).length;
const shapes = (id: string) => screen.getAllByTestId(id).map((node) => node.props);
const closeTo = (actual: unknown[], expected: number[]) => {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, i) => expect(Number(actual[i])).toBeCloseTo(value));
};

describe('the screen', () => {
  const asked = (params: Record<string, string>) => jest.mocked(useLocalSearchParams).mockReturnValue(params);
  const selectedTab = () => screen.getAllByRole('tab').filter((t) => t.props.accessibilityState.selected).map((t) => t.props.accessibilityLabel);
  afterEach(() => void asked({}));

  test('u3 AC 6 a heart request opens on Heart once the data arrives', async () => {
    asked({ metric: 'heart', at: '1' });
    await mount();
    await ready();

    expect(selectedTab()).toEqual(['Heart']);
    expectTexts('RESTING HEART RATE');
  });

  test('u3 AC 6 a sleep request opens on Sleep through the route', async () => {
    asked({ metric: 'sleep', at: '2' });
    await mount(repo(), labsRepo(), <ActivityRoute />);
    await ready();

    expect(selectedTab()).toEqual(['Sleep']);
    expectTexts('SLEEP LAST NIGHT');
  });

  test('u3 AC 9 an unknown metric opens on Steps', async () => {
    asked({ metric: 'bogus', at: '3' });
    await mount();
    await ready();

    expect(selectedTab()).toEqual(['Steps']);
  });

  test('AC 1 AC 2 AC 5 opens on Steps with the plan, seven bars and the sessions', async () => {
    await mount();
    await ready();

    expect(screen.getByRole('header', { name: 'Activity' })).toBeOnTheScreen();
    expectTexts("THIS WEEK'S PLAN", 'Zone 2 cardio', 'FOR LIVER · METABOLIC', '95', '/ 150 min', '/ 2 sessions', '/ 1 session', 'FOR HEART · LUNG');
    expectTexts('Easy pace, you can still talk', 'Any full-body session', 'Short hard efforts with rests', NOTE);
    for (const label of [
      'Zone 2 cardio, Easy pace, you can still talk, 95 of 150 min, 3 active days, for liver · metabolic',
      'Strength, Any full-body session, 1 of 2 sessions, 1 active day, for longevity · metabolic',
      'Intervals, Short hard efforts with rests, 0 of 1 session, 0 active days, for heart · lung',
    ]) {
      expect(screen.getByLabelText(label)).toBeOnTheScreen();
    }
    expectTexts('STEPS TODAY', '6,482', 'of 8,000', 'NOT USED IN YOUR SCORES', '7-day average 8,319 · 4 of 7 days over goal');
    expectTexts('Zone 2 ride', 'TODAY', '5.2 km · 31 min · avg 138 bpm', 'LONGEVITY');
    expect(screen.getByRole('tab', { name: 'Steps' }).props.accessibilityState).toEqual({ selected: true });
    expect(drawn('step-bar')).toBe(7);
    expect(drawn('goal-line')).toBe(1);
    expect(tree()).toContain('"GOAL 8K"');
    expect(drawn('plan-day-filled')).toBe(4);
    expect(tree()).not.toContain('NaN');
  });

  test('AC 3 Heart shows resting heart rate over seven ranges with dots', async () => {
    await mount();
    await ready();
    await tab('Heart');

    expectTexts('RESTING HEART RATE', '56', 'bpm', 'LINKED TO HEART · LUNG', 'Bars show daily low to high · dot is resting · dashed line 60');
    expect(drawn('heart-bar')).toBe(7);
    expect(drawn('resting-dot')).toBe(7);
    expect(drawn('step-bar')).toBe(0);
    expect(drawn('goal-line')).toBe(1);
    // A label on the reference line sat under the last bar: the sub line carries the number.
    expect(tree()).not.toContain('"RESTING 60"');
    expect(screen.getByRole('tab', { name: 'Heart' }).props.accessibilityState).toEqual({ selected: true });
    expect(tree()).not.toContain('NaN');
  });

  test('AC 4 Sleep shows the length, the breakdown and the axis', async () => {
    await mount();
    await ready();
    await tab('Sleep');

    expectTexts('SLEEP LAST NIGHT', '7:12', 'h', 'LINKED TO BRAIN', 'Deep 1:35 · REM 1:35 · Light 3:27 · Awake 0:35');
    expect(drawn('sleep-segment')).toBe(15);
    for (const text of ['AWAKE', 'REM', 'LIGHT', 'DEEP', '10:48 PM', '2:24 AM', '6:00 AM']) expect(tree()).toContain(`"${text}"`);
    expect(tree()).not.toContain('NaN');
  });

  test('v3f u1 AC 5 each step bar is as tall as its day', async () => {
    await mount();
    await ready();

    const heights = [9810, 12034, 4120, 8265, 10102, 7421, 6482].map((value) => (value / 14000) * 114);
    const bars = shapes('step-bar');
    closeTo(bars.map((bar) => bar.height), heights);
    closeTo(bars.map((bar) => Number(bar.y) + Number(bar.height)), Array(7).fill(120));
  });

  test('v3f u1 AC 6 heart ranges, resting dots and the reference sit on one scale', async () => {
    await mount();
    await ready();
    await tab('Heart');

    const y = (bpm: number) => 120 - ((bpm - 40) / 140) * 114;
    const low = [53, 54, 52, 55, 54, 52, 53];
    const high = [148, 162, 118, 141, 155, 139, 134];
    const bars = shapes('heart-bar');
    closeTo(bars.map((bar) => bar.y), high.map(y));
    closeTo(bars.map((bar) => bar.height), low.map((value, i) => y(value) - y(high[i])));
    closeTo(shapes('resting-dot').map((dot) => dot.cy), [58, 57, 56, 59, 57, 56, 56].map(y));
    closeTo(shapes('goal-line').map((line) => line.y1), [y(60)]);
  });

  test('v3f u1 AC 7 each sleep segment sits on its stage row', async () => {
    await mount();
    await ready();
    await tab('Sleep');

    closeTo(shapes('sleep-segment').map((segment) => segment.y), [9, 61, 87, 61, 35, 61, 87, 61, 35, 9, 61, 87, 35, 61, 9]);
  });

  test('v3f u1 AC 8 each chart reads its data aloud', async () => {
    await mount();
    await ready();

    expect(screen.getByLabelText('Steps, last 7 days: F 9810, S 12034, S 4120, M 8265, T 10102, W 7421, T 6482')).toBeOnTheScreen();
    await tab('Heart');
    expect(
      screen.getByLabelText(
        'Heart rate, last 7 days: F resting 58, range 53 to 148; S resting 57, range 54 to 162; S resting 56, range 52 to 118; M resting 59, range 55 to 141; T resting 57, range 54 to 155; W resting 56, range 52 to 139; T resting 56, range 53 to 134',
      ),
    ).toBeOnTheScreen();
    await tab('Sleep');
    expect(screen.getByLabelText('Sleep stages last night from 10:48 PM to 6:00 AM')).toBeOnTheScreen();
  });

  test('AC 6 u11 AC 1 the source line names the store and opens Manage', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await mount(repo(), labsRepo(), <ActivityScreen os="android" />);
    await ready();

    await fireEvent.press(screen.getByRole('link', { name: 'HEALTH CONNECT · SYNCED JUST NOW ›' }));

    expect(jest.mocked(router.push).mock.calls).toEqual([['/manage']]);
  });

  test('u11 AC 1 a forced iOS screen on Android carries the platform to Manage', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await mount(repo(), labsRepo(), <ActivityScreen os="ios" />);
    await ready();

    await fireEvent.press(screen.getByRole('link', { name: 'APPLE HEALTH · SYNCED JUST NOW ›' }));

    expect(jest.mocked(router.push).mock.calls).toEqual([[{ pathname: '/manage', params: { platform: 'ios' } }]]);
  });

  test('AC 6 on iOS the source line names Apple Health', async () => {
    await mount(repo(), labsRepo(), <ActivityScreen os="ios" />);
    await ready();

    expect(screen.getByText('APPLE HEALTH · SYNCED JUST NOW ›')).toBeOnTheScreen();
  });

  test.each([
    [0, 'JUST NOW'],
    [59_999, 'JUST NOW'],
    [60_000, '1 MIN AGO'],
    [8 * 60_000 + 30_000, '8 MIN AGO'],
    [59 * 60_000, '59 MIN AGO'],
    [60 * 60_000, '1 H AGO'],
    [26 * 60 * 60_000, '26 H AGO'],
  ])('AC 6 %i ms since the read says %s', (elapsed, text) => {
    expect(sourceLine('android', 1_000, 1_000 + elapsed)).toBe(`HEALTH CONNECT · SYNCED ${text} ›`);
  });

  test('AC 15 Log a session is a 44 tall button that does nothing, above the exact footer', async () => {
    const health = reads();
    await mount(repo({ getWeek: health }));
    await ready();

    const button = screen.getByRole('button', { name: 'Log a session' });
    expect(screen.getByText('Log a session')).toBeOnTheScreen();
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ minHeight: 44, marginVertical: -12 });
    await fireEvent.press(button);

    expect(router.push).not.toHaveBeenCalled();
    expect(health).toHaveBeenCalledTimes(1);
    expect(screen.getByText(FOOTER)).toBeOnTheScreen();
  });

  test('AC 7 an empty week keeps the layout with dashes and no bars', async () => {
    await mount(new FakeSource({ scenario: 'empty' }), labsRepo(), <ActivityScreen os="android" />);
    await ready();

    expectTexts('No sessions in the last 7 days', 'No steps in the last 7 days');
    // Letters repeat the row labels, so screen readers skip them.
    for (const [letter, times] of [['F', 1], ['S', 2], ['M', 1], ['T', 2], ['W', 1]] as const) {
      expect(screen.getAllByText(letter, { includeHiddenElements: true })).toHaveLength(times);
    }
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(drawn('step-bar')).toBe(0);
    await tab('Heart');
    expect(drawn('heart-bar') + drawn('resting-dot')).toBe(0);
    await tab('Sleep');
    expectTexts('No sleep recorded last night');
    expect(drawn('sleep-segment')).toBe(0);
    expect(tree()).not.toContain('NaN');
  });

  test('AC 11 with labs failed the plan and links go, health values stay', async () => {
    await mount(repo(), labsRepo(failedLabs));
    await ready();

    expectTexts('Plan unavailable right now', '6,482', '7-day average 8,319', 'Zone 2 ride');
    expect(screen.queryByText(/LINKED|NOT USED|of 8,000|over goal|LIVER/)).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(drawn('goal-line')).toBe(0);
    await tab('Heart');
    expectTexts('56', 'Bars show daily low to high · dot is resting');
    expect(drawn('goal-line')).toBe(0);
  });
});

describe('reads', () => {
  test.each([
    ['network', SNAPSHOT],
    ['cache', CACHED],
  ])('AC 10 a %s snapshot reads the week with its age', async (_name, snapshot) => {
    const getWeek = reads();
    await mount(repo({ getWeek }), labsRepo(async () => snapshot));
    await ready();

    expect(getWeek.mock.calls).toEqual([[{ age: 37 }]]);
  });

  test('AC 10 pending labs does not read the week', async () => {
    const getWeek = reads();
    await mount(repo({ getWeek }), labsRepo(() => new Promise(() => {})));
    await act(async () => {});

    expect(screen.getByTestId('activity-loading')).toBeOnTheScreen();
    expect(getWeek).not.toHaveBeenCalled();
  });

  test('AC 10 failed labs reads the week with no age', async () => {
    const getWeek = reads();
    await mount(repo({ getWeek }), labsRepo(failedLabs));
    await ready();

    expect(getWeek.mock.calls).toEqual([[{ age: null }]]);
  });

  test('labs recovering keeps the values on screen while the week for the new age loads', async () => {
    const getWeek = jest.fn((o: { age: number | null }) =>
      o.age === null ? new FakeSource().getWeek(o) : new Promise<HealthWeekResult>(() => {}),
    );
    const getReport = jest.fn(async (): Promise<LabsSnapshot> => SNAPSHOT).mockImplementationOnce(failedLabs);
    await mount(repo({ getWeek }), { getReport });
    await ready();

    await act(async () => focus());
    await screen.findByText('FOR LIVER · METABOLIC');

    expect(getWeek).toHaveBeenLastCalledWith({ age: 37 });
    expectTexts('6,482');
    expect(screen.queryByTestId('activity-loading')).toBeNull();
    // The stand-in week dates the source line from its own read.
    expect(screen.getByText(/SYNCED (JUST NOW|\d+ (MIN|H) AGO) ›/)).toBeOnTheScreen();
  });

  test('labs recovering keeps the values on screen when the week for the new age fails', async () => {
    const getWeek = jest.fn((o: { age: number | null }) =>
      o.age === null ? new FakeSource().getWeek(o) : Promise.reject<HealthWeekResult>(new Error('MARKER')),
    );
    const getReport = jest.fn(async (): Promise<LabsSnapshot> => SNAPSHOT).mockImplementationOnce(failedLabs);
    await mount(repo({ getWeek }), { getReport });
    await ready();

    await act(async () => focus());
    await screen.findByText('FOR LIVER · METABOLIC');
    await waitFor(() => expect(getWeek).toHaveBeenLastCalledWith({ age: 37 }));
    await act(async () => {});

    expectTexts('6,482');
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  test('AC 12 an unresolved read shows the loading view', async () => {
    await mount(repo({ getWeek: () => new Promise(() => {}) }));

    expect(screen.getByTestId('activity-loading')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Activity' })).toBeOnTheScreen();
    expect(screen.queryByText('SESSIONS')).toBeNull();
  });

  test('AC 12 a failed read shows fixed copy and Try again reads again', async () => {
    const getWeek = reads().mockRejectedValueOnce(new Error('MARKER'));
    await mount(repo({ getWeek }));

    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(tree()).not.toContain('MARKER');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    await ready();
    expect(getWeek).toHaveBeenCalledTimes(2);
  });

  test('AC 12 a health source error keeps its safe message', async () => {
    const error = new HealthSourceError('updateRequired');
    await mount(repo({ getWeek: async () => Promise.reject(error) }));

    expect(await screen.findByText(error.message)).toBeOnTheScreen();
  });

  test('a failed access read with nothing on screen is the error view', async () => {
    await mount(repo({ getAccess: async () => Promise.reject(new Error('MARKER')) }));

    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
  });

  test('a failed refetch keeps what is on screen', async () => {
    const getWeek = reads();
    await mount(repo({ getWeek }));
    await ready();
    getWeek.mockRejectedValue(new Error('MARKER'));

    await act(async () => focus());

    await waitFor(() => expect(getWeek).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expectTexts('6,482');
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  test('v3f u1 AC 4 a failed labs refetch keeps the plan targets', async () => {
    const getReport = jest.fn(failedLabs).mockImplementationOnce(async () => SNAPSHOT);
    const { client } = await mount(repo(), { getReport });
    await ready();

    await act(async () => focus());

    await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.status).toBe('error'));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    expectTexts('FOR LIVER · METABOLIC', 'of 8,000');
    expect(screen.queryByText('Plan unavailable right now')).toBeNull();
  });

  test('AC 8 permissionDenied behind a granted gate is an error, and Try again reads access and week', async () => {
    const getWeek = reads().mockResolvedValueOnce({ status: 'permissionDenied' });
    const getAccess = jest.fn(() => new FakeSource().getAccess());
    await mount(repo({ getWeek, getAccess }));
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    await ready();
    expect(getWeek).toHaveBeenCalledTimes(2);
    expect(getAccess).toHaveBeenCalledTimes(2);
  });

  test('a cached permissionDenied week shows loading while it reads again', async () => {
    const getWeek = reads().mockResolvedValueOnce({ status: 'permissionDenied' });
    await mount(repo({ getWeek }));
    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    getWeek.mockImplementation(() => new Promise<HealthWeekResult>(() => {}));

    await act(async () => focus());

    expect(await screen.findByTestId('activity-loading')).toBeOnTheScreen();
    expect(getWeek).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  test('AC 13 focus and foreground each read health and labs again', async () => {
    const getWeek = reads();
    const labs = labsRepo();
    const { view } = await mount(repo({ getWeek }), labs);
    await ready();
    const counts = () => [getWeek.mock.calls.length, jest.mocked(labs.getReport).mock.calls.length];

    await act(async () => focus());
    await waitFor(() => expect(counts()).toEqual([2, 2]));
    await act(async () => appStateHandlers.forEach((handler) => handler('background')));
    expect(counts()).toEqual([2, 2]);
    await act(async () => appStateHandlers.forEach((handler) => handler('active')));
    await waitFor(() => expect(counts()).toEqual([3, 3]));

    await view.unmount();
    expect(appStateHandlers.size).toBe(0);
  });

  test('AC 6 a return while the read hangs moves the sync age', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 3, 8), advanceTimers: true });
    const getWeek = reads();
    await mount(repo({ getWeek }), labsRepo(), <ActivityScreen os="android" />);
    await ready();
    getWeek.mockImplementation(() => new Promise<HealthWeekResult>(() => {}));
    jest.setSystemTime(new Date(2026, 11, 3, 10, 30));

    await act(async () => appStateHandlers.forEach((handler) => handler('active')));

    expect(screen.getByText('HEALTH CONNECT · SYNCED 2 H AGO ›')).toBeOnTheScreen();
    jest.useRealTimers();
  });
});

describe('the route', () => {
  test('AC 16 granted access draws the screen', async () => {
    await mount(repo(), labsRepo(), <ActivityRoute />);

    expect(await ready()).toBeOnTheScreen();
  });

  test.each([
    ['permissionDenied', "Volo can't read your activity"],
    ['notInstalled', 'Health Connect needs installing'],
  ] as const)('AC 12 %s shows the blocked view', async (scenario, title) => {
    await mount(repo({}, scenario), labsRepo(), <ActivityRoute />);

    expect(await screen.findByText(title)).toBeOnTheScreen();
    expect(screen.queryByText('SESSIONS')).toBeNull();
  });
});
