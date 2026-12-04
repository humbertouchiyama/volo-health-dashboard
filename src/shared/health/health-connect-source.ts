import {
  aggregateGroupByPeriod,
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
  type RecordResult,
} from 'react-native-health-connect';

import {
  HEALTH_DATA_TYPES,
  READ_FAILED,
  type ActivityDay,
  type HealthAccess,
  type HealthDataType,
  type HealthWeek,
  type HealthWeekResult,
  type HeartRateSample,
  type HistoryType,
  type RepositoryResult,
  type Workout,
  type Zone2Band,
} from './types';
import {
  countDaysWithData,
  countWakeDates,
  dedupeSessions,
  toDistanceMeters,
  toHeartRateSamples,
  toSleepSession,
  toStepDays,
  toVo2Max,
  toWorkouts,
  type StepDay,
} from './health-connect-mapper';
import { HealthSourceError, type HealthRepository } from './health-repository';
import { lastDataDate } from './last-data-date';
import { parseLocalDate, toLocalDate } from './local-date';
import { heartDay, zone2Band, zone2Minutes } from './zone2';

const RECORD_TYPES = {
  steps: 'Steps',
  heartRate: 'HeartRate',
  sleep: 'SleepSession',
  workouts: 'ExerciseSession',
  distance: 'Distance',
  vo2Max: 'Vo2Max',
} as const satisfies Record<HealthDataType, string>;
const readOf = (type: HealthDataType) => ({ accessType: 'read', recordType: RECORD_TYPES[type] }) as const;
const READS = HEALTH_DATA_TYPES.map(readOf); // AC 2: six reads, nothing else
const WEEK_DAYS = 7;
const HISTORY_DAYS = 30;

type Permission = { accessType: string; recordType: string };
type Unavailable = 'notInstalled' | 'updateRequired';
type DayGroups = 'Steps' | 'HeartRate';

const grantedTypes = (granted: Permission[]): HealthDataType[] =>
  HEALTH_DATA_TYPES.filter((type) =>
    granted.some((p) => p.accessType === 'read' && p.recordType === RECORD_TYPES[type]),
  );

export class HealthConnectSource implements HealthRepository {
  private readonly now: () => Date;
  private ready: Promise<void> | null = null;
  private lastData: string | null = null;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
  }

  // Availability comes back as a status, never as a throw (AC 1).
  async getAccess(): Promise<HealthAccess> {
    const unavailable = await availability();
    if (unavailable) return { status: unavailable };
    await this.ensureReady();
    return toAccess(await getGrantedPermissions());
  }

  async requestAccess(): Promise<HealthAccess> {
    const unavailable = await availability();
    if (unavailable) return { status: unavailable };
    await this.ensureReady();
    return toAccess(await requestPermission(READS));
  }

  async getWeek({ age }: { age: number | null }): Promise<HealthWeekResult> {
    return withFixedError(async () => {
      await this.ensureReady();
      const types = grantedTypes(await getGrantedPermissions());
      if (types.length === 0) return { status: 'permissionDenied' };

      const now = this.now();
      const today = toLocalDate(now);
      const dates = lastDates(now, WEEK_DAYS);
      const result = await this.readWeek(new Set(types), { now, today, dates, band: zone2Band(age) });
      if (result.status === 'ok') this.lastData = lastDataDate(result.data);
      return result;
    });
  }

  async getHistoryCount(type: HistoryType): Promise<RepositoryResult<number>> {
    return withFixedError(async () => {
      await this.ensureReady();
      if (!grantedTypes(await getGrantedPermissions()).includes(type)) return { status: 'permissionDenied' };
      const count = await this.countHistory(type, this.now());
      return count === 0 ? { status: 'empty' } : { status: 'ok', data: count };
    });
  }

  getLastDataDate(): string | null {
    return this.lastData;
  }

  // The native launch is unguarded, so check status first (D2, f1 u2).
  async openSettings(): Promise<void> {
    const unavailable = await availability();
    if (unavailable) throw new HealthSourceError(unavailable);
    openHealthConnectSettings();
  }

  private async readWeek(
    granted: Set<HealthDataType>,
    { now, today, dates, band }: { now: Date; today: string; dates: string[]; band: Zone2Band },
  ): Promise<HealthWeekResult> {
    const weekStart = midnight(dates[0]);
    const end = midnight(today, 1);
    const [stepDays, heartRecords, sleepRecords, sessionRecords, vo2Records] = await Promise.all([
      granted.has('steps') ? this.readDailyGroups('Steps', WEEK_DAYS, now) : null,
      // One day before day 1 keeps records that cross the first midnight (v1).
      granted.has('heartRate') ? readAllRecords('HeartRate', midnight(dates[0], -1), end) : null,
      granted.has('sleep') ? readAllRecords('SleepSession', midnight(today, -2), end) : [],
      granted.has('workouts') ? readAllRecords('ExerciseSession', weekStart, end) : [],
      granted.has('vo2Max') ? readAllRecords('Vo2Max', midnight(today, -HISTORY_DAYS), end) : [],
    ]);

    const steps = stepDays ? toStepDays(stepDays, dates) : null;
    const samples = heartRecords ? toHeartRateSamples(heartRecords) : null;
    const sessions = sessionRecords.filter((record) => Date.parse(record.startTime) >= weekStart.getTime());
    const workouts = await withDistances(toWorkouts(sessions, samples ?? [], samples ? band : null), granted);

    const days = dates.map((date, i) => toActivityDay(date, steps?.[i] ?? null, samples, band));
    const data: HealthWeek = {
      today,
      readAt: now.toISOString(),
      days,
      sleep: toSleepSession(sleepRecords, today),
      workouts,
      vo2Max: toVo2Max(vo2Records),
      zone2Band: band,
    };
    const hasData =
      days.some((day) => day.steps !== null || day.heart !== null) ||
      data.sleep !== null ||
      workouts.length > 0 ||
      data.vo2Max !== null;
    return { status: hasData ? 'ok' : 'empty', data };
  }

  // AC 12: one aggregate for steps / heart rate, paged reads for the rest.
  private async countHistory(type: HistoryType, now: Date): Promise<number> {
    const start = midnight(toLocalDate(now), -(HISTORY_DAYS - 1));
    const end = midnight(toLocalDate(now), 1);
    const first = toLocalDate(start);
    // A skipped midnight adds a bucket before the window.
    const countBuckets = async (recordType: DayGroups) =>
      countDaysWithData(
        (await this.readDailyGroups(recordType, HISTORY_DAYS, now)).filter((g) => g.startTime.slice(0, 10) >= first),
      );
    switch (type) {
      case 'steps':
        return countBuckets('Steps');
      case 'heartRate':
        return countBuckets('HeartRate');
      case 'workouts':
        return dedupeSessions(
          (await readAllRecords('ExerciseSession', start, end)).filter((s) => Date.parse(s.startTime) >= start.getTime()),
        ).length;
      case 'sleep': {
        // Counted by wake date, so day 1's night starts the evening before.
        const nights = await readAllRecords('SleepSession', midnight(first, -1), end);
        return countWakeDates(nights.filter((night) => toLocalDate(new Date(night.endTime)) >= first));
      }
      case 'vo2Max':
        return (await readAllRecords('Vo2Max', start, end)).length > 0 ? 1 : 0;
    }
  }

  // Calendar-day buckets keep DST days at 23 or 25 hours; Health Connect slices by local day.
  private async readDailyGroups<T extends DayGroups>(recordType: T, days: number, now: Date) {
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    let start = new Date(y, m, d - (days - 1));
    // A skipped midnight would shift every bucket, so start a day earlier.
    if (start.getHours() !== 0) start = new Date(y, m, d - days);
    return aggregateGroupByPeriod({
      recordType,
      timeRangeFilter: between(start, new Date(y, m, d + 1)),
      timeRangeSlicer: { period: 'DAYS', length: 1 },
    });
  }

  private async ensureReady(): Promise<void> {
    const unavailable = await availability();
    if (unavailable) throw new HealthSourceError(unavailable);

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

// AC 10: only our own message leaves a read, never native text or values.
async function withFixedError<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    throw error instanceof HealthSourceError ? error : new Error(READ_FAILED);
  }
}

// A status call that fails counts as not installed (f1 u2).
async function availability(): Promise<Unavailable | null> {
  const status = await getSdkStatus().catch(() => SdkAvailabilityStatus.SDK_UNAVAILABLE);
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'updateRequired';
  return status === SdkAvailabilityStatus.SDK_AVAILABLE ? null : 'notInstalled';
}

function toAccess(granted: Permission[]): HealthAccess {
  const types = grantedTypes(granted);
  return types.length === 0 ? { status: 'denied' } : { status: 'granted', types };
}

// The first sample of the next day closes the last gap of this one (AC 11).
function toActivityDay(
  date: string,
  step: StepDay | null,
  samples: HeartRateSample[] | null,
  band: Zone2Band,
): ActivityDay {
  const steps = step?.hasData ? step.count : null;
  const first = samples?.findIndex((s) => toLocalDate(new Date(s.time)) === date) ?? -1;
  if (!samples || first === -1) return { date, steps, zone2Minutes: null, heart: null };
  let last = first;
  while (last + 1 < samples.length && toLocalDate(new Date(samples[last + 1].time)) === date) last++;
  const daySamples = samples.slice(first, last + 1);
  return {
    date,
    steps,
    zone2Minutes: zone2Minutes(samples.slice(first, last + 2), band),
    heart: heartDay(daySamples),
  };
}

async function withDistances(
  workouts: Omit<Workout, 'distanceMeters'>[],
  granted: Set<HealthDataType>,
): Promise<Workout[]> {
  return Promise.all(
    workouts.map(async (workout) => {
      if (!granted.has('distance')) return { ...workout, distanceMeters: null };
      const result = await aggregateRecord({
        recordType: 'Distance',
        timeRangeFilter: { operator: 'between', startTime: workout.start, endTime: workout.end },
      });
      return { ...workout, distanceMeters: toDistanceMeters(result) };
    }),
  );
}

function lastDates(now: Date, days: number): string[] {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  return Array.from({ length: days }, (_, i) => toLocalDate(new Date(y, m, d - (days - 1 - i))));
}

function midnight(date: string, offsetDays = 0): Date {
  const [y, m, d] = parseLocalDate(date);
  return new Date(y, m, d + offsetDays);
}

const between = (start: Date, end: Date) =>
  ({ operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() }) as const;

type ReadType = 'HeartRate' | 'SleepSession' | 'ExerciseSession' | 'Vo2Max';

async function readAllRecords<T extends ReadType>(recordType: T, start: Date, end: Date): Promise<RecordResult<T>[]> {
  const timeRangeFilter = between(start, end);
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
