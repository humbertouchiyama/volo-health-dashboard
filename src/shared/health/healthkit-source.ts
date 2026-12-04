import {
  AuthorizationRequestStatus,
  getRequestStatusForAuthorization,
  isHealthDataAvailable,
  queryCategorySamples,
  queryQuantitySamples,
  queryStatisticsCollectionForQuantity,
  queryWorkoutSamples,
  requestAuthorization,
} from '@kingstinct/react-native-healthkit';
import { Linking } from 'react-native';

import { HealthSourceError, type HealthRepository } from './health-repository';
import {
  pickNight,
  toActivityDays,
  toDayTotals,
  toHeartSamples,
  toSleepNights,
  toVo2Max,
  toWorkouts,
  wakeDate,
} from './healthkit-mapper';
import { lastDataDate } from './last-data-date';
import { toLocalDate } from './local-date';
import {
  HEALTH_DATA_TYPES,
  READ_FAILED,
  type HealthAccess,
  type HealthWeek,
  type HealthWeekResult,
  type HistoryType,
  type RepositoryResult,
} from './types';
import { zone2Band } from './zone2';

const READS = [
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierHeartRate',
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierVO2Max',
  'HKWorkoutTypeIdentifier',
] as const; // Read-only set (spec AC 1, Q1).
const WEEK_DAYS = 7;
const HISTORY_DAYS = 30;
const VO2_DAYS = 30;

type Access = 'unsupported' | 'denied' | 'granted';
type Window = { startDate: Date; endDate: Date };
// AC 4, AC 11: daily statistics per quantity.
const DAY_STATISTICS = {
  HKQuantityTypeIdentifierStepCount: { statistic: 'cumulativeSum', unit: 'count', pick: 'sum' },
  HKQuantityTypeIdentifierHeartRate: { statistic: 'discreteAverage', unit: 'count/min', pick: 'average' },
} as const;
type DayQuantity = keyof typeof DAY_STATISTICS;

// AC 12: only our own message leaves a library call, never native text or values; no retry.
async function call<T>(fn: () => T | Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    throw new Error(READ_FAILED);
  }
}

export class HealthKitSource implements HealthRepository {
  private readonly now: () => Date;
  private lastData: string | null = null;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
  }

  async getAccess(): Promise<HealthAccess> {
    return toAccess(await this.access());
  }

  async requestAccess(): Promise<HealthAccess> {
    if (!(await call(isHealthDataAvailable))) return { status: 'unsupported' };
    await call(() => requestAuthorization({ toRead: READS }));
    return this.getAccess();
  }

  async getWeek({ age }: { age: number | null }): Promise<HealthWeekResult> {
    if (!(await this.assertReadable())) return { status: 'permissionDenied' };
    const now = this.now();
    const today = toLocalDate(now);
    const dates = lastDates(now, WEEK_DAYS);
    const band = zone2Band(age);
    const workoutWindow = this.window(WEEK_DAYS - 1);

    const [stepBuckets, heartRecords, sleepRecords, workoutRecords, vo2Records] = await call(() =>
      Promise.all([
        this.dayStatistics('HKQuantityTypeIdentifierStepCount', WEEK_DAYS - 1),
        // One day before day 1 keeps the pair that crosses its first midnight (AC 6).
        queryQuantitySamples('HKQuantityTypeIdentifierHeartRate', {
          limit: 0,
          ascending: true,
          unit: 'count/min',
          filter: { date: this.window(WEEK_DAYS) },
        }),
        queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, filter: { date: this.window(2) } }),
        queryWorkoutSamples({ limit: 0, ascending: false, filter: { date: workoutWindow } }),
        queryQuantitySamples('HKQuantityTypeIdentifierVO2Max', {
          limit: 1,
          ascending: false,
          unit: 'ml/(kg*min)',
          filter: { date: { startDate: localDay(now, -VO2_DAYS), endDate: now } },
        }),
      ]),
    );

    const samples = toHeartSamples(heartRecords);
    const days = toActivityDays(dates, toDayTotals(stepBuckets, dates, 'sum'), samples, band);
    const workouts = toWorkouts(startsIn(workoutRecords, workoutWindow), samples, band);
    const data: HealthWeek = {
      today,
      readAt: now.toISOString(),
      days,
      sleep: pickNight(toSleepNights(sleepRecords), today),
      workouts,
      vo2Max: toVo2Max(vo2Records),
      zone2Band: band,
    };
    // u4 AC 9: empty only when nothing at all came back.
    const hasData =
      days.some((day) => day.steps !== null || day.heart !== null) ||
      data.sleep !== null ||
      workouts.length > 0 ||
      data.vo2Max !== null;
    if (hasData) this.lastData = lastDataDate(data);
    return { status: hasData ? 'ok' : 'empty', data };
  }

  async getHistoryCount(type: HistoryType): Promise<RepositoryResult<number>> {
    if (!(await this.assertReadable())) return { status: 'permissionDenied' };
    const count = await call(() => this.countHistory(type));
    return count === 0 ? { status: 'empty' } : { status: 'ok', data: count };
  }

  getLastDataDate(): string | null {
    return this.lastData;
  }

  // u4 contract: unavailable rejects and opens nothing; otherwise Volo's page in iOS Settings (AC 13).
  async openSettings(): Promise<void> {
    const available = await call(isHealthDataAvailable).catch(() => false);
    if (!available) throw new HealthSourceError('unsupported');
    void Linking.openSettings().catch(() => {});
  }

  // AC 11: 30 local days.
  private async countHistory(type: HistoryType): Promise<number> {
    const now = this.now();
    const dates = lastDates(now, HISTORY_DAYS);
    const window = this.window(HISTORY_DAYS - 1);
    const daysWith = async (id: DayQuantity) => {
      const buckets = await this.dayStatistics(id, HISTORY_DAYS - 1);
      // A skipped-midnight bucket before day 1 has no date in the window, so it is ignored.
      const totals = toDayTotals(buckets, dates, DAY_STATISTICS[id].pick);
      return [...totals.values()].filter((value) => value !== null).length;
    };
    switch (type) {
      case 'steps':
        return daysWith('HKQuantityTypeIdentifierStepCount');
      case 'heartRate':
        return daysWith('HKQuantityTypeIdentifierHeartRate');
      case 'workouts': {
        const records = await queryWorkoutSamples({ limit: 0, ascending: false, filter: { date: window } });
        return toWorkouts(startsIn(records, window), [], zone2Band(null)).length;
      }
      case 'sleep': {
        // Counted by wake date, so day 1's night starts the evening before.
        const records = await queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', {
          limit: 0,
          filter: { date: this.window(HISTORY_DAYS) },
        });
        return new Set(toSleepNights(records).map(wakeDate).filter((date) => date >= dates[0])).size;
      }
      case 'vo2Max': {
        const records = await queryQuantitySamples('HKQuantityTypeIdentifierVO2Max', {
          limit: 1,
          ascending: false,
          unit: 'ml/(kg*min)',
          filter: { date: window },
        });
        return records.length > 0 ? 1 : 0;
      }
    }
  }

  // AC 4/5: 1-day buckets anchored at a local midnight; a skipped midnight starts a day earlier (v1 guard).
  private dayStatistics(id: DayQuantity, daysBack: number) {
    const { statistic, unit } = DAY_STATISTICS[id];
    const now = this.now();
    let anchor = localDay(now, -daysBack);
    if (anchor.getHours() !== 0) anchor = localDay(now, -daysBack - 1);
    return queryStatisticsCollectionForQuantity(id, [statistic], anchor, { day: 1 }, {
      filter: { date: { startDate: anchor, endDate: localDay(now, 1) } },
      unit,
    });
  }

  // False = denied; unsupported throws (AC 3, AC 11).
  private async assertReadable(): Promise<boolean> {
    const access = await this.access();
    if (access === 'unsupported') throw new HealthSourceError('unsupported');
    return access === 'granted';
  }

  // AC 2: HealthKit hides read denials, so "unnecessary" means asked and answered.
  private async access(): Promise<Access> {
    if (!(await call(isHealthDataAvailable))) return 'unsupported';
    const status = await call(() => getRequestStatusForAuthorization({ toRead: READS }));
    return status === AuthorizationRequestStatus.unnecessary ? 'granted' : 'denied';
  }

  private window(daysBack: number): Window {
    const now = this.now();
    return { startDate: localDay(now, -daysBack), endDate: localDay(now, 1) };
  }
}

function toAccess(access: Access): HealthAccess {
  return access === 'granted' ? { status: 'granted', types: [...HEALTH_DATA_TYPES] } : { status: access };
}

// Local midnight `offset` days from `now`, built from parts (AC 10).
function localDay(now: Date, offset: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
}

function lastDates(now: Date, days: number): string[] {
  return Array.from({ length: days }, (_, i) => toLocalDate(localDay(now, i - (days - 1))));
}

// HealthKit returns overlapping samples; a session counts on the day it starts (u4 rule).
function startsIn<T extends { startDate: Date }>(records: readonly T[], window: Window): T[] {
  return records.filter((record) => record.startDate.getTime() >= window.startDate.getTime());
}
