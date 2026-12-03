import type { HeartRateSample, RepositoryResult, SleepSession, SleepStage, StepsDay, TodaySummary } from '../types';
import type { HealthRepository } from './health-repository';
import { toLocalDate } from './local-date';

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
    if (!this.granted) return { status: 'permissionDenied' };
    if (this.scenario === 'empty') return { status: 'empty' };
    if (this.scenario === 'error') throw new Error('Something went wrong while reading your data.');
    return { status: 'ok', data: buildSummary(new Date(this.fixedTime ?? Date.now())) };
  }

  async requestPermissions(): Promise<boolean> {
    this.granted = true;
    return true;
  }
}

function buildSummary(now: Date): TodaySummary {
  const stepsWeek = buildStepsWeek(now);
  return {
    date: toLocalDate(now),
    steps: stepsWeek[stepsWeek.length - 1].count,
    stepsWeek,
    heartRate: buildHeartRate(now),
    sleep: buildSleep(now),
  };
}

// Noon keeps calendar-day steps clear of DST changes.
function buildStepsWeek(now: Date): StepsDay[] {
  return WEEK_STEPS.map((count, i) => {
    const daysBack = WEEK_STEPS.length - 1 - i;
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack, 12);
    return { date: toLocalDate(day), count };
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
