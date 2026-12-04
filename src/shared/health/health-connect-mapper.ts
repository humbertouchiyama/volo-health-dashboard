import type {
  AggregateResult,
  AggregationGroupResult,
  ExerciseSessionRecord,
  HeartRateRecord,
  SleepSessionRecord,
  Vo2MaxRecord,
} from 'react-native-health-connect';

import type { HeartRateSample, SleepSession, SleepStage, Vo2MaxReading, Workout, WorkoutKind, Zone2Band } from './types';
import { addDays, toLocalDate } from './local-date';
import { sortByTime, zone2Minutes } from './zone2';

export type StepDay = { date: string; count: number; hasData: boolean };

// Bucket startTime is device-local and zone-less (2026-12-03T00:00).
export function toStepDays(groups: AggregationGroupResult<'Steps'>[], dates: string[]): StepDay[] {
  const byDate = new Map(groups.map((group) => [group.startTime.slice(0, 10), group.result]));
  return dates.map((date) => {
    const result = byDate.get(date);
    const hasData = result !== undefined && bucketHasData(result);
    return { date, count: result ? Math.round(result.COUNT_TOTAL ?? 0) : 0, hasData };
  });
}

// A bucket counts only when it holds data (AC 12).
export function countDaysWithData(groups: AggregationGroupResult<'Steps' | 'HeartRate'>[]): number {
  return groups.filter((group) => bucketHasData(group.result)).length;
}

// Android 14 can return a grouped bucket with a total and no data origins.
function bucketHasData(result: { dataOrigins: string[]; COUNT_TOTAL?: number; MEASUREMENTS_COUNT?: number }): boolean {
  return result.dataOrigins.length > 0 || (result.COUNT_TOTAL ?? result.MEASUREMENTS_COUNT ?? 0) > 0;
}

export function toHeartRateSamples(records: Pick<HeartRateRecord, 'samples'>[]): HeartRateSample[] {
  return sortByTime(records.flatMap((record) => record.samples.map((s) => ({ time: s.time, bpm: s.beatsPerMinute }))));
}

type SleepRecord = Pick<SleepSessionRecord, 'startTime' | 'endTime' | 'stages'>;

// Longest session ending on the date, else on the day before.
export function toSleepSession(records: SleepRecord[], date: string): SleepSession | null {
  const night = longestEndingOn(records, date) ?? longestEndingOn(records, addDays(date, -1));
  if (!night) return null;
  const stages = [...(night.stages ?? [])]
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
    .map(({ stage, startTime, endTime }) => ({ kind: STAGE_KINDS[stage] ?? 'unknown', start: startTime, end: endTime }));
  return { start: night.startTime, end: night.endTime, minutes: toMinutes(night), stages };
}

// Distinct local wake dates (AC 12).
export function countWakeDates(records: Pick<SleepSessionRecord, 'endTime'>[]): number {
  return new Set(records.map((record) => toLocalDate(new Date(record.endTime)))).size;
}

// Library SleepStageType values; any other number is unknown.
const STAGE_KINDS: Partial<Record<number, SleepStage['kind']>> = {
  1: 'awake',
  3: 'awake',
  4: 'light',
  5: 'deep',
  6: 'rem',
};

// Library ExerciseType values.
const WORKOUT_KINDS: Partial<Record<number, WorkoutKind>> = {
  56: 'run',
  57: 'run',
  8: 'ride',
  9: 'ride',
  79: 'walk',
  37: 'hike',
  73: 'swim',
  74: 'swim',
  70: 'strength',
  81: 'strength',
  36: 'interval',
  83: 'yoga',
};

export function toWorkoutKind(exerciseType: number): WorkoutKind {
  return WORKOUT_KINDS[exerciseType] ?? 'other';
}

export type SessionRecord = Pick<
  ExerciseSessionRecord,
  'startTime' | 'endTime' | 'exerciseType' | 'title' | 'segments' | 'metadata'
>;

// band null = no heart-rate grant. Deduped, newest first (AC 7, AC 11).
export function toWorkouts(
  records: SessionRecord[],
  samples: HeartRateSample[],
  band: Zone2Band | null,
): Omit<Workout, 'distanceMeters'>[] {
  return dedupeSessions(records)
    .sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime))
    .map((record) => {
      const [start, end] = [Date.parse(record.startTime), Date.parse(record.endTime)];
      const inside = band ? samples.filter((s) => Date.parse(s.time) >= start && Date.parse(s.time) <= end) : [];
      const hasHeart = band !== null && inside.length > 0;
      const mean = inside.reduce((sum, s) => sum + s.bpm, 0) / inside.length;
      return {
        id: record.metadata?.id ?? record.startTime,
        kind: toWorkoutKind(record.exerciseType),
        title: record.title ?? null,
        date: toLocalDate(new Date(record.startTime)),
        start: record.startTime,
        end: record.endTime,
        minutes: toMinutes(record),
        avgBpm: hasHeart ? Math.round(mean) : null,
        zone2Minutes: hasHeart && band ? zone2Minutes(inside, band) : null,
        exerciseCount: new Set((record.segments ?? []).map((s) => s.segmentType)).size || null,
      };
    });
}

// Keeps the longer of two sessions that overlap by more than half the shorter (watch + phone copies).
export function dedupeSessions<T extends Pick<SessionRecord, 'startTime' | 'endTime'>>(records: T[]): T[] {
  const kept: T[] = [];
  for (const record of [...records].sort((a, b) => duration(b) - duration(a))) {
    const own = duration(record);
    const clash = kept.some((other) => overlap(record, other) > own / 2);
    if (!clash) kept.push(record);
  }
  return kept;
}

// Latest reading, 0.1 rounding (AC 8).
export function toVo2Max(records: Pick<Vo2MaxRecord, 'time' | 'vo2MillilitersPerMinuteKilogram'>[]): Vo2MaxReading | null {
  const latest = [...records].sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
  if (!latest) return null;
  return { value: Math.round(latest.vo2MillilitersPerMinuteKilogram * 10) / 10, date: toLocalDate(new Date(latest.time)) };
}

export function toDistanceMeters(result: Pick<AggregateResult<'Distance'>, 'DISTANCE' | 'dataOrigins'>): number | null {
  return result.dataOrigins.length === 0 ? null : Math.round(result.DISTANCE.inMeters);
}

type Interval = { startTime: string; endTime: string };

function longestEndingOn(records: SleepRecord[], date: string): SleepRecord | undefined {
  return records.filter((record) => isOn(record.endTime, date)).sort((a, b) => duration(b) - duration(a))[0];
}

const duration = (record: Interval) => Date.parse(record.endTime) - Date.parse(record.startTime);

const toMinutes = (record: Interval) => Math.round(duration(record) / 60_000);

const overlap = (a: Interval, b: Interval) =>
  Math.min(Date.parse(a.endTime), Date.parse(b.endTime)) - Math.max(Date.parse(a.startTime), Date.parse(b.startTime));

const isOn = (instant: string, date: string) => toLocalDate(new Date(instant)) === date;
