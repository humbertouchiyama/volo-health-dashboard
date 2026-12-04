import type { HeartRateSample, RepositoryResult, SleepSession, SleepStage, StepsDay, TodaySummary } from '../types';
import type { HealthRepository } from './health-repository';
import { assertDayCount, parseLocalDate, toLocalDate } from './local-date';

type FakeScenario = 'ready' | 'empty' | 'error' | 'permissionDenied';

const WEEK_STEPS = [7421, 9810, 12034, 4120, 8265, 10102, 6482];
const HEART_RATE_BPM = [58, 56, 57, 71, 84, 76, 92, 68, 74, 81, 66, 61];
const SLEEP_MINUTES = 432;
const SLEEP_STAGES: [SleepStage['kind'], number][] = [
  ['awake', 10],
  ['light', 50],
  ['deep', 55],
  ['light', 45],
  ['rem', 30],
  ['awake', 10],
  ['light', 60],
  ['deep', 40],
  ['rem', 35],
  ['light', 52],
  ['rem', 30],
  ['awake', 15],
];
const MINUTE_MS = 60_000;

export class FakeSource implements HealthRepository {
  private readonly scenario: FakeScenario;
  private readonly fixedTime: number | undefined;
  private granted: boolean;

  constructor(options: { scenario?: FakeScenario; now?: Date } = {}) {
    this.scenario = options.scenario ?? 'ready';
    this.fixedTime = options.now?.getTime();
    this.granted = this.scenario !== 'permissionDenied';
  }

  async getTodaySummary(): Promise<RepositoryResult<TodaySummary>> {
    return this.respond(buildSummary);
  }

  async getStepsHistory(days: number): Promise<RepositoryResult<StepsDay[]>> {
    assertDayCount(days);
    return this.respond((now) => buildStepsHistory(now, days));
  }

  async getHeartRate(date: string): Promise<RepositoryResult<HeartRateSample[]>> {
    parseLocalDate(date);
    return this.respond((now) => (date === toLocalDate(now) ? buildHeartRate(now) : null));
  }

  async getSleep(date: string): Promise<RepositoryResult<SleepSession>> {
    parseLocalDate(date);
    return this.respond((now) => {
      const sleep = buildSleep(now);
      return date === toLocalDate(now) || date === toLocalDate(new Date(sleep.end)) ? sleep : null;
    });
  }

  async requestPermissions(): Promise<boolean> {
    this.granted = true;
    return true;
  }

  // A null from build means no data for that request.
  private respond<T>(build: (now: Date) => T | null): RepositoryResult<T> {
    if (!this.granted) return { status: 'permissionDenied' };
    if (this.scenario === 'empty') return { status: 'empty' };
    if (this.scenario === 'error') throw new Error('Something went wrong while reading your data.');
    const data = build(new Date(this.fixedTime ?? Date.now()));
    return data === null ? { status: 'empty' } : { status: 'ok', data };
  }
}

function buildSummary(now: Date): TodaySummary {
  const stepsWeek = buildStepsHistory(now, WEEK_STEPS.length);
  return {
    date: toLocalDate(now),
    steps: stepsWeek[stepsWeek.length - 1].count,
    stepsWeek,
    heartRate: buildHeartRate(now),
    sleep: buildSleep(now),
  };
}

// Noon keeps calendar-day steps clear of DST changes. The fixture week repeats backwards.
function buildStepsHistory(now: Date, days: number): StepsDay[] {
  return Array.from({ length: days }, (_, i) => {
    const daysBack = days - 1 - i;
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack, 12);
    return { date: toLocalDate(day), count: WEEK_STEPS[WEEK_STEPS.length - 1 - (daysBack % WEEK_STEPS.length)] };
  });
}

function buildHeartRate(now: Date): HeartRateSample[] {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const spacing = (now.getTime() - midnight) / (HEART_RATE_BPM.length - 1);
  return HEART_RATE_BPM.map((bpm, i) => ({ time: toInstant(midnight + Math.round(i * spacing)), bpm }));
}

function buildSleep(now: Date): SleepSession {
  const sixOn = (day: number) => new Date(now.getFullYear(), now.getMonth(), day, 6);
  const todaySix = sixOn(now.getDate());
  const end = (todaySix > now ? sixOn(now.getDate() - 1) : todaySix).getTime();
  const start = end - SLEEP_MINUTES * MINUTE_MS;

  let cursor = start;
  const stages = SLEEP_STAGES.map(([kind, minutes]) => {
    const stageStart = cursor;
    cursor += minutes * MINUTE_MS;
    return { kind, start: toInstant(stageStart), end: toInstant(cursor) };
  });

  return { start: toInstant(start), end: toInstant(end), stages };
}

function toInstant(time: number): string {
  return new Date(time).toISOString();
}
