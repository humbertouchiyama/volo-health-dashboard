import type {
  CategorySample,
  QuantitySample,
  QueryStatisticsResponse,
  Source,
  WorkoutSample,
} from '@kingstinct/react-native-healthkit';

import { dedupeSessions } from './health-connect-mapper';
import { addDays, toLocalDate } from './local-date';
import type {
  ActivityDay,
  HeartRateSample,
  SleepSession,
  SleepStage,
  Vo2MaxReading,
  Workout,
  WorkoutKind,
  Zone2Band,
} from './types';
import { heartDay, sortByTime, zone2Minutes } from './zone2';

// Library records stop here; every output is our own type (spec Trap domains).
export type StatisticsBucket = Pick<QueryStatisticsResponse, 'startDate' | 'sumQuantity' | 'averageQuantity'>;
export type QuantityReading = Pick<QuantitySample, 'startDate' | 'quantity'>;
export type WorkoutRecord = Pick<WorkoutSample, 'uuid' | 'startDate' | 'endDate' | 'totalDistance'> & {
  workoutActivityType: number;
  metadata?: Record<string, unknown>;
};
export type SleepRecord = Pick<CategorySample, 'startDate' | 'endDate'> & {
  value: number;
  sourceRevision: { source: Pick<Source, 'bundleIdentifier'> };
};

const NIGHT_GAP_MS = 60 * 60_000; // AC 9

// Buckets map by local start date, never by toISOString (AC 5).
export function toDayTotals(
  buckets: readonly StatisticsBucket[],
  dates: string[],
  pick: 'sum' | 'average',
): Map<string, number | null> {
  const byDate = new Map<string, number>();
  for (const bucket of buckets) {
    const quantity = pick === 'sum' ? bucket.sumQuantity : bucket.averageQuantity;
    if (bucket.startDate && quantity) byDate.set(toLocalDate(bucket.startDate), Math.round(quantity.quantity));
  }
  return new Map(dates.map((date) => [date, byDate.get(date) ?? null]));
}

export function toHeartSamples(samples: readonly QuantityReading[]): HeartRateSample[] {
  return sortByTime(samples.map((s) => ({ time: s.startDate.toISOString(), bpm: Math.round(s.quantity) })));
}

// The first sample of the next day closes the last gap of this one (AC 6).
export function toActivityDays(
  dates: string[],
  steps: Map<string, number | null>,
  samples: HeartRateSample[],
  band: Zone2Band,
): ActivityDay[] {
  return dates.map((date) => {
    const daySamples = samples.filter((s) => sampleDate(s) === date);
    const base = { date, steps: steps.get(date) ?? null };
    if (daySamples.length === 0) return { ...base, zone2Minutes: null, heart: null };
    const lastTime = Date.parse(daySamples[daySamples.length - 1].time);
    const next = samples.find((s) => Date.parse(s.time) > lastTime && sampleDate(s) !== date);
    const window = next ? [...daySamples, next] : daySamples;
    return { ...base, zone2Minutes: zone2Minutes(window, band), heart: heartDay(daySamples) };
  });
}

// HKWorkoutActivityType raw values.
const WORKOUT_KINDS: Partial<Record<number, WorkoutKind>> = {
  37: 'run',
  13: 'ride',
  52: 'walk',
  24: 'hike',
  46: 'swim',
  50: 'strength',
  20: 'strength',
  63: 'interval',
  57: 'yoga',
};

// Deduped like u4, newest first (AC 7).
export function toWorkouts(workouts: readonly WorkoutRecord[], samples: HeartRateSample[], band: Zone2Band): Workout[] {
  const sessions = workouts.map((record) => ({
    record,
    startTime: record.startDate.toISOString(),
    endTime: record.endDate.toISOString(),
  }));
  return dedupeSessions(sessions)
    .sort((a, b) => b.record.startDate.getTime() - a.record.startDate.getTime())
    .map(({ record, startTime, endTime }) => {
      const [start, end] = [record.startDate.getTime(), record.endDate.getTime()];
      const inside = samples.filter((s) => Date.parse(s.time) >= start && Date.parse(s.time) < end);
      const brand = record.metadata?.HKWorkoutBrandName;
      const distance = record.totalDistance?.quantity;
      return {
        id: record.uuid,
        kind: WORKOUT_KINDS[record.workoutActivityType] ?? 'other',
        title: typeof brand === 'string' ? brand : null,
        date: toLocalDate(record.startDate),
        start: startTime,
        end: endTime,
        minutes: Math.round((end - start) / 60_000),
        distanceMeters: typeof distance === 'number' ? Math.round(distance) : null,
        avgBpm: inside.length ? Math.round(inside.reduce((sum, s) => sum + s.bpm, 0) / inside.length) : null,
        zone2Minutes: inside.length ? zone2Minutes(inside, band) : null,
        exerciseCount: null, // HealthKit has no segments
      };
    });
}

// HKCategoryValueSleepAnalysis raw values.
const IN_BED = 0;
const ASLEEP = new Set([1, 3, 4, 5]);
const STAGE_KINDS: Partial<Record<number, SleepStage['kind']>> = { 1: 'unknown', 2: 'awake', 3: 'light', 4: 'deep', 5: 'rem' };

// Nights cluster all sources (gap ≤ 60 min), then keep one source per night (AC 9).
export function toSleepNights(samples: readonly SleepRecord[]): SleepSession[] {
  const sorted = samples
    .filter((s) => s.value !== IN_BED)
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  const clusters: SleepRecord[][] = [];
  let clusterEnd = -Infinity;
  for (const sample of sorted) {
    if (sample.startDate.getTime() - clusterEnd > NIGHT_GAP_MS) clusters.push([]);
    clusters[clusters.length - 1].push(sample);
    clusterEnd = Math.max(clusterEnd, sample.endDate.getTime());
  }
  // A cluster with no asleep sample is not a night: it would displace a real one.
  return clusters.filter((cluster) => cluster.some((s) => ASLEEP.has(s.value))).map(toNight);
}

function toNight(cluster: SleepRecord[]): SleepSession {
  const asleep = new Map<string, number>();
  for (const s of cluster) {
    const id = s.sourceRevision.source.bundleIdentifier;
    const ms = ASLEEP.has(s.value) ? s.endDate.getTime() - s.startDate.getTime() : 0;
    asleep.set(id, (asleep.get(id) ?? 0) + ms);
  }
  // Most asleep minutes wins; a tie goes to the smaller id.
  const [source] = [...asleep].sort(([a, am], [b, bm]) => bm - am || (a < b ? -1 : a > b ? 1 : 0))[0];
  const own = cluster.filter((s) => s.sourceRevision.source.bundleIdentifier === source);
  const start = Math.min(...own.map((s) => s.startDate.getTime()));
  const end = Math.max(...own.map((s) => s.endDate.getTime()));
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    minutes: Math.round((end - start) / 60_000),
    stages: own.map((s) => ({
      kind: STAGE_KINDS[s.value] ?? 'unknown',
      start: s.startDate.toISOString(),
      end: s.endDate.toISOString(),
    })),
  };
}

// Same rule as health-connect-mapper (spec AC 7/9).
export function pickNight(nights: SleepSession[], today: string): SleepSession | null {
  return longestEndingOn(nights, today) ?? longestEndingOn(nights, addDays(today, -1)) ?? null;
}

export const wakeDate = (night: SleepSession): string => toLocalDate(new Date(night.end));

// Latest reading, 0.1 rounding (AC 8).
export function toVo2Max(samples: readonly QuantityReading[]): Vo2MaxReading | null {
  const latest = [...samples].sort((a, b) => b.startDate.getTime() - a.startDate.getTime())[0];
  if (!latest) return null;
  return { value: Math.round(latest.quantity * 10) / 10, date: toLocalDate(latest.startDate) };
}

const sampleDate = (sample: HeartRateSample) => toLocalDate(new Date(sample.time));

function longestEndingOn(nights: SleepSession[], date: string): SleepSession | undefined {
  return nights.filter((night) => wakeDate(night) === date).sort((a, b) => b.minutes - a.minutes)[0];
}
