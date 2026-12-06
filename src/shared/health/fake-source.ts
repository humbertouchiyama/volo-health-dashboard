import { getActiveScenario, type FakeHealthScenario } from '@/shared/visual/scenario';

import {
  DISCONNECT_FAILED,
  HEALTH_DATA_TYPES,
  READ_FAILED,
  type ActivityDay,
  type CountType,
  type HealthAccess,
  type HealthDataType,
  type HealthWeek,
  type HealthWeekResult,
  type RepositoryResult,
  type SleepSession,
  type SleepStage,
  type Workout,
} from './types';
import { memoryConnectionStore, type ConnectionState, type ConnectionStore } from './connection-store';
import { HealthSourceError, type HealthRepository } from './health-repository';
import { parseLocalDate, toLocalDate } from './local-date';
import { zone2Band } from './zone2';

export const DESIGN_NOW = new Date(2026, 11, 3, 18, 30); // Thu: days read F S S M T W T

// Design numbers (Move, Today, Connect), oldest day first (AC 13).
const STEPS = [9810, 12034, 4120, 8265, 10102, 7421, 6482];
const HEART_LOW = [53, 54, 52, 55, 54, 52, 53];
const HEART_HIGH = [148, 162, 118, 141, 155, 139, 134];
const RESTING = [58, 57, 56, 59, 57, 56, 56];
const ZONE2 = [33, 0, 40, 0, 0, 0, 22];
const HISTORY: Record<CountType, number> = { steps: 30, workouts: 11, heartRate: 30, sleep: 27, restingHeartRate: 30, vo2Max: 0 };
// ConnectIOSDone counts since the first blood test (u7 AC 13).
const LONG_HISTORY: Record<CountType, number> = { steps: 612, workouts: 148, heartRate: 598, sleep: 401, restingHeartRate: 598, vo2Max: 0 };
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
// Meets the Zone 2 and strength goals; the default week is unchanged (plan-success-motion spec AC 9).
const GOAL_ZONE2 = [33, 0, 40, 0, 35, 30, 22];
const GOAL_WORKOUT: FakeWorkout = { id: 'fake-4', kind: 'strength', title: 'Strength, upper body', day: 1, from: [18, 0], to: [18, 40], minutes: 40, distanceMeters: null, avgBpm: null, zone2Minutes: 0, exerciseCount: 5 };
const MINUTE_MS = 60_000;
const LAST_DATA = '2026-11-26'; // StateHealth: last data 26 NOV

export class FakeSource implements HealthRepository {
  private readonly initial: FakeHealthScenario | undefined;
  private readonly now: Date;
  private readonly store: ConnectionStore;
  private readonly history: 'recent' | 'long';
  private requested = false;
  private types: HealthDataType[] | null = null; // null: all seven

  constructor(
    options: { scenario?: FakeHealthScenario; now?: Date; store?: ConnectionStore; history?: 'recent' | 'long' } = {},
  ) {
    this.initial = options.scenario;
    this.now = options.now ?? DESIGN_NOW;
    this.store = options.store ?? memoryConnectionStore();
    this.history = options.history ?? 'recent';
  }

  async getAccess(): Promise<HealthAccess> {
    const scenario = this.scenario();
    if (scenario === 'notInstalled' || scenario === 'updateRequired') return { status: scenario };
    const state = await this.flags();
    if (state.stopped) return { status: 'denied', stopped: true };
    if (!this.granted(scenario)) return { status: 'denied' };
    return { status: 'granted', types: this.types ?? [...HEALTH_DATA_TYPES], pastData: state.pastDataAsked ? 'requested' : 'offered' };
  }

  async requestAccess(types: readonly HealthDataType[] = HEALTH_DATA_TYPES): Promise<HealthAccess> {
    const scenario = this.scenario();
    if (scenario === 'notInstalled' || scenario === 'updateRequired') return { status: scenario };
    if (types.length === 0) return this.getAccess();
    const state = await this.flags();
    if (state.stopped) await this.save({ ...state, stopped: false });
    this.requested = true;
    this.types = HEALTH_DATA_TYPES.filter((type) => types.includes(type));
    return this.getAccess();
  }

  async requestPastData(): Promise<HealthAccess> {
    this.assertReadable(this.scenario());
    await this.save({ ...(await this.flags()), pastDataAsked: true });
    return this.getAccess();
  }

  async disconnect(): Promise<void> {
    await this.store.write({ stopped: true, pastDataAsked: false }).catch(() => {
      throw new Error(DISCONNECT_FAILED);
    });
    this.types = null;
  }

  async getWeek({ age }: { age: number | null }): Promise<HealthWeekResult> {
    const scenario = this.scenario();
    this.assertReadable(scenario);
    if ((await this.flags()).stopped || !this.granted(scenario)) return { status: 'permissionDenied' };
    if (scenario === 'empty') return { status: 'empty', data: emptyWeek(this.now, age) };
    if (scenario === 'error') throw new Error(READ_FAILED);
    const built = buildWeek(this.now, age, scenario === 'earlyMorning', scenario === 'goalMet');
    const week = scenario === 'noSleep' ? { ...built, sleep: null, sleepNights: 0 } : built;
    const data = blank(week, new Set(this.types ?? HEALTH_DATA_TYPES));
    return { status: hasData(data) ? 'ok' : 'empty', data };
  }

  async getHistoryCount(type: CountType, options: { since?: string } = {}): Promise<RepositoryResult<number>> {
    const scenario = this.scenario();
    this.assertReadable(scenario);
    if ((await this.flags()).stopped || !this.granted(scenario)) return { status: 'permissionDenied' };
    if (this.types && !this.types.includes(type)) return { status: 'permissionDenied' };
    // Holds the import screen mid-read for the visual state.
    if (scenario === 'importing' && (type === 'heartRate' || type === 'sleep')) return new Promise(() => {});
    if (scenario === 'empty' || (scenario === 'noSleep' && type === 'sleep')) return { status: 'empty' };
    if (scenario === 'error') throw new Error(READ_FAILED);
    const { since } = options;
    if (since !== undefined && new Date(...parseLocalDate(since)) > this.now) return { status: 'empty' };
    const count = (this.history === 'long' && since !== undefined ? LONG_HISTORY : HISTORY)[type];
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

  // A failing flag read or write is a read failure (u7 AC 6).
  private flags(): Promise<ConnectionState> {
    return this.store.read().catch(() => {
      throw new Error(READ_FAILED);
    });
  }

  private save(state: ConnectionState): Promise<void> {
    return this.store.write(state).catch(() => {
      throw new Error(READ_FAILED);
    });
  }
}

// Ungranted types read as no data (u7 AC 13).
function blank(week: HealthWeek, granted: Set<HealthDataType>): HealthWeek {
  const days = week.days.map((day): ActivityDay => {
    const steps = granted.has('steps') ? day.steps : null;
    if (!granted.has('heartRate') || !day.heart) return { ...day, steps, zone2Minutes: null, heart: null };
    const restingBpm = granted.has('restingHeartRate') ? day.heart.restingBpm : null;
    return { ...day, steps, heart: { ...day.heart, restingBpm } };
  });
  const workouts = granted.has('workouts')
    ? week.workouts.map((w) => ({
        ...w,
        distanceMeters: granted.has('distance') ? w.distanceMeters : null,
        ...(granted.has('heartRate') ? null : { avgBpm: null, zone2Minutes: null }),
      }))
    : [];
  const sleep = granted.has('sleep');
  return {
    ...week,
    days,
    sleep: sleep ? week.sleep : null,
    sleepNights: sleep ? week.sleepNights : 0,
    workouts,
    vo2Max: granted.has('vo2Max') ? week.vo2Max : null,
  };
}

function hasData(week: HealthWeek): boolean {
  return (
    week.days.some((day) => day.steps !== null || day.heart !== null) ||
    week.sleepNights > 0 ||
    week.workouts.length > 0 ||
    week.vo2Max !== null
  );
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
    sleepNights: 0,
    workouts: [],
    vo2Max: null,
    zone2Band: zone2Band(age),
  };
}

function buildWeek(now: Date, age: number | null, early: boolean, goalMet: boolean): HealthWeek {
  const days: ActivityDay[] = STEPS.map((steps, i) => ({
    date: toLocalDate(localTime(now, i, 12)),
    steps,
    zone2Minutes: (goalMet ? GOAL_ZONE2 : ZONE2)[i],
    heart: { lowBpm: HEART_LOW[i], highBpm: HEART_HIGH[i], restingBpm: RESTING[i] },
  }));
  const workouts = (goalMet ? [...WORKOUTS, GOAL_WORKOUT] : WORKOUTS).map(({ day, from, to, ...workout }) => ({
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
    sleepNights: 7,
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
