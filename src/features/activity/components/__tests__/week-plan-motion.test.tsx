import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { Colors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { HEALTH_DATA_TYPES, type HealthWeek } from '@/shared/health/types';
import { STATUS_COLOR } from '@/shared/scores/score-status';

import { type ActivityInput, type ActivityState, type ActivityView, buildActivityView, type PlanTargets } from '../../hooks/use-activity';
import { ActivityScreen } from '../activity-screen';
import type { PlanMemory } from '../plan-entrance';
import { WeekPlan } from '../week-plan';

let mockState: ActivityState = { status: 'loading' };

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn(), useLocalSearchParams: () => ({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../hooks/use-activity', () => ({ ...jest.requireActual('../../hooks/use-activity'), useActivity: () => mockState }));

type Animated = { color?: string; transform: { scale: number }[] };
const animatedOf = (node: unknown) => (getAnimatedStyle as unknown as (n: unknown) => Animated)(node);
const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

type Row = NonNullable<ActivityView['plan']>[number];
const DATES = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const row = (on: number[], { done = '95', met = false, from = 0 } = {}): Row => {
  const dates = DATES.slice(from, from + 7);
  return { id: 'zone2', name: 'Zone 2 cardio', hint: 'Easy', forLabel: 'FOR LIVER', tone: 'muted', goal: '150 min', done, met, dates, filled: dates.map((_, i) => on.includes(i)) };
};
const plan = (rows: Row[] | null, memory: PlanMemory) => <WeekPlan letters={['F', 'S', 'S', 'M', 'T', 'W', 'T']} rows={rows} memory={memory} />;
const scales = () => screen.getAllByTestId('plan-day-fill').map((node) => animatedOf(node).transform[0].scale);
const numberStyle = (value: string) => animatedOf(screen.getByText(value));
const GREEN = { color: STATUS_COLOR.excellent, transform: [{ scale: 1 }] };
const WHITE = { color: Colors.dark.fg, transform: [{ scale: 1 }] };

const targets = (zone2: number, strength: number, intervals: number): PlanTargets => ({
  stepsGoal: 8000,
  restingReference: 60,
  plan: [
    { id: 'zone2', name: 'Zone 2 cardio', goal: zone2, areas: [] },
    { id: 'strength', name: 'Strength', goal: strength, areas: [] },
    { id: 'intervals', name: 'Intervals', goal: intervals, areas: [] },
  ],
  metricLinks: { steps: [], heart: [], sleep: [] },
});

async function goalWeek(): Promise<HealthWeek> {
  const result = await new FakeSource({ scenario: 'goalMet' }).getWeek({ age: 37 });
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
  return result.data;
}

const view = (week: HealthWeek, over: Partial<ActivityInput> = {}) =>
  buildActivityView({ week, granted: [...HEALTH_DATA_TYPES], targets: targets(160, 2, 1), ...over });

beforeEach(() => {
  jest.useFakeTimers();
  setMotionReduced(false);
});

afterEach(() => {
  jest.useRealTimers();
});

test('AC 1 met needs a known value at or over the goal', async () => {
  const week = await goalWeek();

  const rows = view(week).plan ?? [];
  expect(rows.map((r) => r.met)).toEqual([true, true, false]);
  expect(view(week, { targets: targets(161, 2, 1) }).plan?.[0].met).toBe(false);

  const unknown = { ...week, days: week.days.map((day) => ({ ...day, zone2Minutes: null })) };
  const none = view(unknown, { granted: ['steps'], targets: targets(0, 0, 0) }).plan ?? [];
  expect(none.map((r) => r.met)).toEqual([false, false, false]);
  expect(none.map((r) => r.done)).toEqual(['—', '—', '—']);

  for (const r of rows) {
    expect(r.dates).toEqual(week.days.map((day) => day.date));
    for (const date of r.dates) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }
});

test('AC 2 AC 3 colour and label', async () => {
  setMotionReduced(true);
  const strength: Row = { ...row([0, 6], { done: '1' }), id: 'strength', name: 'Strength' };
  await render(plan([row([0, 6], { done: '160', met: true }), strength], new Map()));

  expect(numberStyle('160')).toMatchObject(GREEN);
  expect(numberStyle('1')).toMatchObject(WHITE);
  expect(screen.getByLabelText('Zone 2 cardio, Easy, 160 of 150 min, 2 active days, goal reached, for liver')).toBeOnTheScreen();
  expect(screen.getByLabelText('Strength, Easy, 1 of 150 min, 2 active days, for liver')).toBeOnTheScreen();
});

test('AC 4 squares pop left to right', async () => {
  await render(plan([row([0, 6])], new Map()));

  expect(screen.getAllByTestId('plan-day-filled')).toHaveLength(2);
  expect(screen.getAllByTestId('plan-day')).toHaveLength(5);
  expect(scales()).toEqual([0, 0]);
  await advance(100);
  expect(scales()[0]).toBeGreaterThan(0);
  expect(scales()[1]).toBe(0);
  await advance(600);
  expect(scales()).toEqual([1, 1]);
});

test('AC 5 the met number turns green with a pulse', async () => {
  await render(plan([row([0], { done: '160', met: true })], new Map()));

  expect(numberStyle('160')).toMatchObject(WHITE);
  await advance(640);
  expect(numberStyle('160').transform[0].scale).toBeGreaterThan(1);
  await advance(400);
  expect(numberStyle('160')).toMatchObject(GREEN);
});

test('AC 6 a removed and returned plan does not replay', async () => {
  const memory: PlanMemory = new Map();
  const rows = [row([0, 6], { done: '160', met: true })];
  const { rerender } = await render(plan(rows, memory));
  await advance(1000);

  await rerender(plan(null, memory));
  await rerender(plan(rows, memory));

  expect(scales()).toEqual([1, 1]);
  expect(numberStyle('160')).toMatchObject(GREEN);
});

test('AC 7 only what turned on animates', async () => {
  const memory: PlanMemory = new Map();
  const { rerender } = await render(plan([row([0, 2])], memory));
  await advance(1000);

  await rerender(plan([row([0, 2, 6], { done: '160', met: true })], memory));

  expect(scales()).toEqual([1, 1, 0]);
  expect(numberStyle('160')).toMatchObject(WHITE);
  await advance(1000);
  expect(scales()).toEqual([1, 1, 1]);
  expect(numberStyle('160')).toMatchObject(GREEN);
});

test('AC 7 a shifted window replays nothing', async () => {
  const memory: PlanMemory = new Map();
  const { rerender } = await render(plan([row([1, 3])], memory));
  await advance(1000);

  await rerender(plan(null, memory));
  await rerender(plan([row([0, 2], { from: 1 })], memory));

  expect(scales()).toEqual([1, 1]);
});

test('AC 8 reduced motion is final', async () => {
  setMotionReduced(true);
  await render(plan([row([0, 6], { done: '160', met: true })], new Map()));

  expect(scales()).toEqual([1, 1]);
  expect(numberStyle('160')).toMatchObject(GREEN);
});

test('AC 6 the screen keeps the memory across loading', async () => {
  const ready: ActivityState = { status: 'ready', view: view(await goalWeek()), syncedAt: 0, nothingSeen: false, refreshing: false, refresh: () => {} };
  const client = new QueryClient();
  const screenOf = () => (
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={new FakeSource()}>
        <ActivityScreen os={Platform.OS} />
      </HealthRepositoryProvider>
    </QueryClientProvider>
  );
  mockState = ready;
  const { rerender } = await render(screenOf());
  await advance(1000);

  mockState = { status: 'loading' };
  await rerender(screenOf());
  expect(screen.queryAllByTestId('plan-day-fill')).toHaveLength(0);
  mockState = ready;
  await rerender(screenOf());

  expect(scales().length).toBeGreaterThan(0);
  expect(scales().every((scale) => scale === 1)).toBe(true);
  expect(numberStyle('160')).toMatchObject(GREEN);
  client.clear();
});
