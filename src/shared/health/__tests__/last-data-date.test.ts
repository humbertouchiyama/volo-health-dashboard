import { lastDataDate } from '../last-data-date';
import type { HealthWeek, Workout } from '../types';
import { zone2Band } from '../zone2';

const dates = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];

const week = (over: Partial<HealthWeek> = {}, steps: Record<string, number> = {}): HealthWeek => ({
  today: '2026-12-03',
  readAt: new Date(2026, 11, 3, 18, 30).toISOString(),
  days: dates.map((date) => ({ date, steps: steps[date] ?? null, zone2Minutes: null, heart: null })),
  sleep: null,
  sleepNights: 0,
  workouts: [],
  vo2Max: null,
  zone2Band: zone2Band(null),
  ...over,
});

const workout = (date: string): Workout => ({
  id: date,
  kind: 'run',
  title: null,
  date,
  start: new Date(2026, 11, 1, 8).toISOString(),
  end: new Date(2026, 11, 1, 9).toISOString(),
  minutes: 60,
  distanceMeters: null,
  avgBpm: null,
  zone2Minutes: null,
  exerciseCount: null,
});

test('AC 15 steps only gives the latest day with steps, zero included', () => {
  expect(lastDataDate(week({}, { '2026-11-28': 10, '2026-11-30': 0 }))).toBe('2026-11-30');
});

test('AC 15 a heart day counts', () => {
  const base = week({}, { '2026-11-28': 10 });
  base.days[4] = { ...base.days[4], heart: { lowBpm: 50, highBpm: 120, restingBpm: null } };
  expect(lastDataDate(base)).toBe('2026-12-01');
});

test('AC 15 a workout newer than the steps wins', () => {
  const data = week({ workouts: [workout('2026-12-02'), workout('2026-11-29')] }, { '2026-11-28': 10 });
  expect(lastDataDate(data)).toBe('2026-12-02');
});

test('AC 15 sleep counts on the local day it ends, just after midnight', () => {
  const start = new Date(2026, 11, 1, 22).toISOString();
  const end = new Date(2026, 11, 2, 0, 10).toISOString();
  const data = week({ sleep: { start, end, minutes: 130, stages: [] } }, { '2026-12-01': 10 });
  expect(lastDataDate(data)).toBe('2026-12-02');
});

test('AC 15 an empty week gives null', () => {
  expect(lastDataDate(week())).toBeNull();
});
