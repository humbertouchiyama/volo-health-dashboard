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

import { secureConnectionStore, type ConnectionState, type ConnectionStore } from './connection-store';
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
import { parseLocalDate, toLocalDate } from './local-date';
import {
  DISCONNECT_FAILED,
  HEALTH_DATA_TYPES,
  READ_FAILED,
  type CountType,
  type HealthAccess,
  type HealthDataType,
  type HealthWeek,
  type HealthWeekResult,
  type RepositoryResult,
} from './types';
import { withResting, zone2Band } from './zone2';

const READS = [
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierVO2Max',
  'HKWorkoutTypeIdentifier',
] as const; // Read-only set (spec AC 1, Q1).
const WEEK_DAYS = 7;
const HISTORY_DAYS = 30;
const VO2_DAYS = 30;
const DAY_MS = 86_400_000;
const RESTING = 'HKQuantityTypeIdentifierRestingHeartRate';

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
  private readonly store: ConnectionStore;
  private lastData: string | null = null;

  constructor(options: { now?: () => Date; store?: ConnectionStore } = {}) {
    this.now = options.now ?? (() => new Date());
    this.store = options.store ?? secureConnectionStore();
  }

  async getAccess(): Promise<HealthAccess> {
    const access = await this.access();
    if (access === 'unsupported') return { status: access };
    if ((await this.flags()).stopped) return { status: 'denied', stopped: true };
    return toAccess(access);
  }

  // HealthKit asks per app, so types only gate the sheet; status decides before the stop flag (u7 AC 1, AC 7).
  async requestAccess(types: readonly HealthDataType[] = HEALTH_DATA_TYPES): Promise<HealthAccess> {
    if (types.length === 0) return this.getAccess();
    if (!(await call(isHealthDataAvailable))) return { status: 'unsupported' };
    const state = await this.flags();
    await call(() => requestAuthorization({ toRead: READS }));
    const access = await this.access();
    if (access === 'granted' && state.stopped) await this.save({ ...state, stopped: false });
    if (access !== 'granted' && state.stopped) return { status: 'denied', stopped: true };
    return toAccess(access);
  }

  // HealthKit has no past-data permission (u7 AC 4).
  async requestPastData(): Promise<HealthAccess> {
    if (!(await call(isHealthDataAvailable))) throw new HealthSourceError('unsupported');
    return this.getAccess();
  }

  // iOS cannot revoke for the user: the flag alone stops reads (u7 Q3).
  async disconnect(): Promise<void> {
    try {
      await this.store.write({ stopped: true, pastDataAsked: false });
    } catch {
      throw new Error(DISCONNECT_FAILED);
    }
  }

  async getWeek({ age }: { age: number | null }): Promise<HealthWeekResult> {
    if (!(await this.assertReadable())) return { status: 'permissionDenied' };
    const now = this.now();
    const today = toLocalDate(now);
    const dates = lastDates(now, WEEK_DAYS);
    const band = zone2Band(age);
    const workoutWindow = this.window(WEEK_DAYS - 1);

    const [stepBuckets, heartRecords, restingRecords, sleepRecords, workoutRecords, vo2Records] = await call(() =>
      Promise.all([
        this.dayStatistics('HKQuantityTypeIdentifierStepCount', WEEK_DAYS - 1),
        // One day before day 1 keeps the pair that crosses its first midnight (AC 6).
        queryQuantitySamples('HKQuantityTypeIdentifierHeartRate', {
          limit: 0,
          ascending: true,
          unit: 'count/min',
          filter: { date: this.window(WEEK_DAYS) },
        }),
        queryQuantitySamples(RESTING, { limit: 0, ascending: true, unit: 'count/min', filter: { date: workoutWindow } }),
        // From the evening before day 1, so its night counts (u7 AC 9).
        queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, filter: { date: this.window(WEEK_DAYS) } }),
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
    const days = withResting(
      toActivityDays(dates, toDayTotals(stepBuckets, dates, 'sum'), samples, band),
      toHeartSamples(restingRecords),
    );
    const workouts = toWorkouts(startsIn(workoutRecords, workoutWindow), samples, band);
    const nights = toSleepNights(sleepRecords);
    const wakes = new Set(nights.map(wakeDate).filter((date) => dates.includes(date)));
    const data: HealthWeek = {
      today,
      readAt: now.toISOString(),
      days,
      sleep: pickNight(nights, today),
      sleepNights: wakes.size,
      workouts,
      vo2Max: toVo2Max(vo2Records),
      zone2Band: band,
    };
    // u4 AC 9: empty only when nothing at all came back.
    const hasData =
      days.some((day) => day.steps !== null || day.heart !== null) ||
      data.sleep !== null ||
      wakes.size > 0 ||
      workouts.length > 0 ||
      data.vo2Max !== null;
    // An older night keeps its date when nothing newer came back (u7 AC 10).
    if (hasData) this.lastData = latest(lastDataDate(data), ...wakes);
    return { status: hasData ? 'ok' : 'empty', data };
  }

  async getHistoryCount(type: CountType, options: { since?: string } = {}): Promise<RepositoryResult<number>> {
    if (!(await this.assertReadable())) return { status: 'permissionDenied' };
    const { since } = options;
    const days = since === undefined ? HISTORY_DAYS : await call(() => dayCount(since, this.now()));
    if (days < 1) return { status: 'empty' };
    const count = await call(() => this.countHistory(type, days));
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

  // AC 11: the last `days` local days, 30 without a since (u7 AC 11).
  private async countHistory(type: CountType, days: number): Promise<number> {
    const now = this.now();
    const dates = lastDates(now, days);
    const window = this.window(days - 1);
    const daysWith = async (id: DayQuantity) => {
      const buckets = await this.dayStatistics(id, days - 1);
      // A skipped-midnight bucket before day 1 has no date in the window, so it is ignored.
      const totals = toDayTotals(buckets, dates, DAY_STATISTICS[id].pick);
      return [...totals.values()].filter((value) => value !== null).length;
    };
    switch (type) {
      case 'steps':
        return daysWith('HKQuantityTypeIdentifierStepCount');
      case 'heartRate':
        return daysWith('HKQuantityTypeIdentifierHeartRate');
      case 'restingHeartRate': {
        const records = await queryQuantitySamples(RESTING, { limit: 0, ascending: true, unit: 'count/min', filter: { date: window } });
        return new Set(toHeartSamples(records).map((s) => toLocalDate(new Date(s.time))).filter((date) => date >= dates[0])).size;
      }
      case 'workouts': {
        const records = await queryWorkoutSamples({ limit: 0, ascending: false, filter: { date: window } });
        return toWorkouts(startsIn(records, window), [], zone2Band(null)).length;
      }
      case 'sleep': {
        // Counted by wake date, so day 1's night starts the evening before.
        const records = await queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', {
          limit: 0,
          filter: { date: this.window(days) },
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

  // False = denied or stopped; unsupported throws (AC 3, AC 11, u7 AC 6).
  private async assertReadable(): Promise<boolean> {
    if (!(await call(isHealthDataAvailable))) throw new HealthSourceError('unsupported');
    if ((await this.flags()).stopped) return false;
    return (await this.access()) === 'granted';
  }

  // A failing flag read or write is a read failure (u7 AC 6).
  private flags(): Promise<ConnectionState> {
    return call(() => this.store.read());
  }

  private save(state: ConnectionState): Promise<void> {
    return call(() => this.store.write(state));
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
  return access === 'granted' ? { status: 'granted', types: [...HEALTH_DATA_TYPES], pastData: 'notOffered' } : { status: access };
}

// Days from local `since` through today, inclusive; Date.UTC keeps DST days whole (u7 AC 11).
function dayCount(since: string, now: Date): number {
  const [sy, sm, sd] = parseLocalDate(since);
  return (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(sy, sm, sd)) / DAY_MS + 1;
}

const latest = (...dates: (string | null)[]): string | null =>
  dates.filter((date): date is string => date !== null).sort().at(-1) ?? null;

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
