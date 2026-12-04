import {
  aggregateGroupByPeriod,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
  type RecordResult,
} from 'react-native-health-connect';

import type { HeartRateSample, RepositoryResult, SleepSession, StepsDay, TodaySummary } from '../types';
import { toHeartRateSamples, toSleepSession, toStepDays, type StepDay } from './health-connect-mapper';
import { HealthSourceError, type HealthRepository } from './health-repository';
import { assertDayCount, parseLocalDate, toLocalDate } from './local-date';

const STEPS_READ = { accessType: 'read', recordType: 'Steps' } as const;
const HEART_RATE_READ = { accessType: 'read', recordType: 'HeartRate' } as const;
const SLEEP_READ = { accessType: 'read', recordType: 'SleepSession' } as const;
const READS = [STEPS_READ, HEART_RATE_READ, SLEEP_READ];
const WEEK_DAYS = 7;

type Permission = { accessType: string; recordType: string };
const isGranted = (granted: Permission[], wanted: Permission) =>
  granted.some((p) => p.accessType === wanted.accessType && p.recordType === wanted.recordType);

export class HealthConnectSource implements HealthRepository {
  private readonly now: () => Date;
  private ready: Promise<void> | null = null;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
  }

  async getTodaySummary(): Promise<RepositoryResult<TodaySummary>> {
    await this.ensureReady();
    const granted = await getGrantedPermissions();
    const allowed = READS.map((read) => isGranted(granted, read));
    if (!allowed.includes(true)) return { status: 'permissionDenied' };
    const [stepsAllowed, heartRateAllowed, sleepAllowed] = allowed;

    const now = this.now();
    const date = toLocalDate(now);
    const [days, heartRate, sleep] = await Promise.all([
      stepsAllowed ? this.readDailySteps(WEEK_DAYS, now) : toStepDays([], lastDates(now, WEEK_DAYS)),
      heartRateAllowed ? this.readHeartRate(date) : [],
      sleepAllowed ? this.readSleep(date) : null,
    ]);
    const today = days[days.length - 1];
    if (!days.some((day) => day.hasData) && heartRate.length === 0 && !sleep) {
      return { status: allowed.includes(false) ? 'permissionDenied' : 'empty' };
    }

    return {
      status: 'ok',
      data: { date, steps: today.hasData ? today.count : null, stepsWeek: toStepsHistory(days), heartRate, sleep },
    };
  }

  async getStepsHistory(days: number): Promise<RepositoryResult<StepsDay[]>> {
    assertDayCount(days);
    return this.readGranted(STEPS_READ, async () => {
      const history = await this.readDailySteps(days, this.now());
      return history.some((day) => day.hasData) ? toStepsHistory(history) : null;
    });
  }

  async getHeartRate(date: string): Promise<RepositoryResult<HeartRateSample[]>> {
    parseLocalDate(date);
    return this.readGranted(HEART_RATE_READ, async () => {
      const samples = await this.readHeartRate(date);
      return samples.length > 0 ? samples : null;
    });
  }

  async getSleep(date: string): Promise<RepositoryResult<SleepSession>> {
    parseLocalDate(date);
    return this.readGranted(SLEEP_READ, () => this.readSleep(date));
  }

  async requestPermissions(): Promise<boolean> {
    await this.ensureReady();
    const granted = await requestPermission(READS);
    return READS.some((read) => isGranted(granted, read));
  }

  // The native launch is unguarded, so check status first (D2, f1 u2).
  async openSettings(): Promise<void> {
    assertAvailable(await getSdkStatus().catch(() => SdkAvailabilityStatus.SDK_UNAVAILABLE));
    openHealthConnectSettings();
  }

  // A null from read means no data.
  private async readGranted<T>(permission: Permission, read: () => Promise<T | null>): Promise<RepositoryResult<T>> {
    await this.ensureReady();
    if (!isGranted(await getGrantedPermissions(), permission)) return { status: 'permissionDenied' };
    const data = await read();
    return data === null ? { status: 'empty' } : { status: 'ok', data };
  }

  // Calendar-day steps keep DST days at 23 or 25 hours; Health Connect slices by local day.
  private async readDailySteps(days: number, now: Date): Promise<StepDay[]> {
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    let start = new Date(y, m, d - (days - 1));
    // A skipped midnight would shift every bucket, so start a day earlier.
    if (start.getHours() !== 0) start = new Date(y, m, d - days);
    const groups = await aggregateGroupByPeriod({
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: start.toISOString(),
        endTime: new Date(y, m, d + 1).toISOString(),
      },
      timeRangeSlicer: { period: 'DAYS', length: 1 },
    });
    return toStepDays(groups, lastDates(now, days));
  }

  private async readHeartRate(date: string): Promise<HeartRateSample[]> {
    return toHeartRateSamples(await readAllRecords('HeartRate', date, 1), date);
  }

  private async readSleep(date: string): Promise<SleepSession | null> {
    return toSleepSession(await readAllRecords('SleepSession', date, 2), date);
  }

  private async ensureReady(): Promise<void> {
    assertAvailable(await getSdkStatus());

    const ready = (this.ready ??= initialize().then((ok) => {
      if (!ok) throw new Error('Could not connect to Health Connect.');
    }));
    try {
      await ready;
    } catch (error) {
      if (this.ready === ready) this.ready = null;
      throw error;
    }
  }
}

function assertAvailable(status: number): void {
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
    throw new HealthSourceError('updateRequired');
  }
  if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) throw new HealthSourceError('notInstalled');
}

function lastDates(now: Date, days: number): string[] {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  return Array.from({ length: days }, (_, i) => toLocalDate(new Date(y, m, d - (days - 1 - i))));
}

const toStepsHistory = (days: StepDay[]): StepsDay[] => days.map(({ date, count }) => ({ date, count }));

// Reads from before the date, so a record that crosses midnight is not lost.
async function readAllRecords<T extends 'HeartRate' | 'SleepSession'>(
  recordType: T,
  date: string,
  daysBefore: number,
): Promise<RecordResult<T>[]> {
  const [y, m, d] = parseLocalDate(date);
  const timeRangeFilter = {
    operator: 'between',
    startTime: new Date(y, m, d - daysBefore).toISOString(),
    endTime: new Date(y, m, d + 1).toISOString(),
  } as const;
  const records: RecordResult<T>[] = [];
  let pageToken: string | undefined;
  do {
    // A null token restarts at page one, so a falsy one is never sent.
    const page = await readRecords(recordType, pageToken ? { timeRangeFilter, pageToken } : { timeRangeFilter });
    records.push(...page.records);
    pageToken = page.pageToken;
  } while (pageToken);
  return records;
}
