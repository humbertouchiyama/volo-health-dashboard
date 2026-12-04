import { getActiveScenario, type FakeHealthScenario } from '@/shared/visual/scenario';

import {
  HEALTH_DATA_TYPES,
  READ_FAILED,
  type ActivityDay,
  type HealthAccess,
  type HealthWeek,
  type HealthWeekResult,
  type HistoryType,
  type RepositoryResult,
  type SleepSession,
  type SleepStage,
  type Workout,
} from './types';
import { HealthSourceError, type HealthRepository } from './health-repository';
import { toLocalDate } from './local-date';
import { zone2Band } from './zone2';

export const DESIGN_NOW = new Date(2026, 11, 3, 18, 30); // Thu: days read F S S M T W T

// Design numbers (Move, Today, Connect), oldest day first (AC 13).
const STEPS = [9810, 12034, 4120, 8265, 10102, 7421, 6482];
const HEART_LOW = [53, 54, 52, 55, 54, 52, 53];
const HEART_HIGH = [148, 162, 118, 141, 155, 139, 134];
const RESTING = [58, 57, 56, 59, 57, 56, 56];
const ZONE2 = [33, 0, 40, 0, 0, 0, 22];
const HISTORY: Record<HistoryType, number> = { steps: 30, workouts: 11, heartRate: 30, sleep: 27, vo2Max: 0 };
const EARLY = { steps: 2140, hour: 7, minute: 40 }; // StateScores offline: AS OF 07:40
const SLEEP_MINUTES = 432;
const SLEEP_END_HOUR = 6;
// Move.dc.html stage sequence, W/L/D/R as awake/light/deep/rem.
const SLEEP_SEQUENCE: [SleepStage['kind'], number][] = [
  ['awake', 8],
  ['light', 30],
  ['deep', 45],
  ['light', 40],
  ['rem', 22],
  ['light', 35],
  ['deep', 30],
  ['light', 25],
  ['rem', 30],
  ['awake', 12],
  ['light', 40],
  ['deep', 20],
  ['rem', 43],
  ['light', 37],
  ['awake', 15],
];
type FakeWorkout = Omit<Workout, 'date' | 'start' | 'end'> & { day: number; from: [number, number]; to: [number, number] };
// day: index into the week, 6 = today; newest first.
const WORKOUTS: FakeWorkout[] = [
  { id: 'fake-1', kind: 'ride', title: 'Zone 2 ride', day: 6, from: [7, 0], to: [7, 45], minutes: 45, distanceMeters: null, avgBpm: 132, zone2Minutes: 22, exerciseCount: null },
  { id: 'fake-2', kind: 'strength', title: 'Strength, lower body', day: 4, from: [18, 0], to: [18, 50], minutes: 50, distanceMeters: null, avgBpm: null, zone2Minutes: 0, exerciseCount: 6 },
  { id: 'fake-3', kind: 'run', title: 'Easy run', day: 2, from: [8, 0], to: [8, 31], minutes: 31, distanceMeters: 5200, avgBpm: 138, zone2Minutes: 25, exerciseCount: null },
];
const MINUTE_MS = 60_000;
const LAST_DATA = '2026-11-26'; // StateHealth: last data 26 NOV

export class FakeSource implements HealthRepository {
  private readonly initial: FakeHealthScenario | undefined;
  private readonly now: Date;
  private requested = false;

  constructor(options: { scenario?: FakeHealthScenario; now?: Date } = {}) {
    this.initial = options.scenario;
    this.now = options.now ?? DESIGN_NOW;
  }

  async getAccess(): Promise<HealthAccess> {
    const scenario = this.scenario();
    if (scenario === 'notInstalled' || scenario === 'updateRequired') return { status: scenario };
    return this.granted(scenario) ? { status: 'granted', types: [...HEALTH_DATA_TYPES] } : { status: 'denied' };
  }

  async requestAccess(): Promise<HealthAccess> {
    const scenario = this.scenario();
    if (scenario === 'notInstalled' || scenario === 'updateRequired') return { status: scenario };
    this.requested = true;
    return { status: 'granted', types: [...HEALTH_DATA_TYPES] };
  }

  async getWeek({ age }: { age: number | null }): Promise<HealthWeekResult> {
    const scenario = this.scenario();
    this.assertReadable(scenario);
    if (!this.granted(scenario)) return { status: 'permissionDenied' };
    if (scenario === 'empty') return { status: 'empty', data: emptyWeek(this.now, age) };
    if (scenario === 'error') throw new Error(READ_FAILED);
    return { status: 'ok', data: buildWeek(this.now, age, scenario === 'earlyMorning') };
  }

  async getHistoryCount(type: HistoryType): Promise<RepositoryResult<number>> {
    const scenario = this.scenario();
    this.assertReadable(scenario);
    if (!this.granted(scenario)) return { status: 'permissionDenied' };
    // Holds the import screen mid-read for the visual state.
    if (scenario === 'importing' && (type === 'heartRate' || type === 'sleep')) return new Promise(() => {});
    if (scenario === 'empty') return { status: 'empty' };
    if (scenario === 'error') throw new Error(READ_FAILED);
    const count = HISTORY[type];
    return count === 0 ? { status: 'empty' } : { status: 'ok', data: count };
  }

  async openSettings(): Promise<void> {
    this.assertReadable(this.scenario());
  }

  getLastDataDate(): string | null {
    return this.granted(this.scenario()) ? null : LAST_DATA;
  }

  // Read per call so a deep-linked visual state wins over the constructor (AC 14).
  private scenario(): FakeHealthScenario {
    return getActiveScenario()?.flags.health ?? this.initial ?? 'ready';
  }

  private granted(scenario: FakeHealthScenario): boolean {
    return scenario !== 'permissionDenied' || this.requested;
  }

  private assertReadable(scenario: FakeHealthScenario): void {
    if (scenario === 'notInstalled' || scenario === 'updateRequired') throw new HealthSourceError(scenario);
  }
}

// Local wall time on the week's day index (0 = six days ago).
function localTime(now: Date, day: number, hour = 0, minute = 0): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + day, hour, minute);
}

function emptyWeek(now: Date, age: number | null): HealthWeek {
  return {
    today: toLocalDate(now),
    readAt: now.toISOString(),
    days: Array.from({ length: 7 }, (_, i) => ({
      date: toLocalDate(localTime(now, i, 12)),
      steps: null,
      zone2Minutes: null,
      heart: null,
    })),
    sleep: null,
    workouts: [],
    vo2Max: null,
    zone2Band: zone2Band(age),
  };
}

function buildWeek(now: Date, age: number | null, early: boolean): HealthWeek {
  const days: ActivityDay[] = STEPS.map((steps, i) => ({
    date: toLocalDate(localTime(now, i, 12)),
    steps,
    zone2Minutes: ZONE2[i],
    heart: { lowBpm: HEART_LOW[i], highBpm: HEART_HIGH[i], restingBpm: RESTING[i] },
  }));
  const workouts = WORKOUTS.map(({ day, from, to, ...workout }) => ({
    ...workout,
    date: toLocalDate(localTime(now, day, 12)),
    start: localTime(now, day, ...from).toISOString(),
    end: localTime(now, day, ...to).toISOString(),
  }));
  const readAt = early ? localTime(now, 6, EARLY.hour, EARLY.minute) : now;
  if (early) days[6] = { ...days[6], steps: EARLY.steps, zone2Minutes: 0 };
  return {
    today: toLocalDate(now),
    readAt: readAt.toISOString(),
    days,
    sleep: buildSleep(now),
    workouts: early ? workouts.filter((w) => w.id !== 'fake-1') : workouts,
    vo2Max: null,
    zone2Band: zone2Band(age),
  };
}

// Ends 06:00 today, or yesterday before 06:00.
function buildSleep(now: Date): SleepSession {
  const todayEnd = localTime(now, 6, SLEEP_END_HOUR);
  const end = (todayEnd > now ? localTime(now, 5, SLEEP_END_HOUR) : todayEnd).getTime();
  const start = end - SLEEP_MINUTES * MINUTE_MS;
  let cursor = start;
  const stages = SLEEP_SEQUENCE.map(([kind, minutes]) => {
    const stageStart = cursor;
    cursor += minutes * MINUTE_MS;
    return { kind, start: new Date(stageStart).toISOString(), end: new Date(cursor).toISOString() };
  });
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), minutes: SLEEP_MINUTES, stages };
}
