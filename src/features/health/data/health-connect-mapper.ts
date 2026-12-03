import type { AggregationGroupResult, HeartRateRecord, SleepSessionRecord } from 'react-native-health-connect';

import type { HeartRateSample, SleepSession, SleepStage, StepsDay } from '../types';
import { addDays, toLocalDate } from './local-date';

export type StepDay = StepsDay & { hasData: boolean };

// Bucket startTime is device-local and zone-less (2026-12-03T00:00).
export function toStepDays(groups: AggregationGroupResult<'Steps'>[], dates: string[]): StepDay[] {
  const byDate = new Map(groups.map((group) => [group.startTime.slice(0, 10), group.result]));
  return dates.map((date) => {
    const result = byDate.get(date);
    const hasData = result !== undefined && result.dataOrigins.length > 0;
    return { date, count: result ? Math.round(result.COUNT_TOTAL ?? 0) : 0, hasData };
  });
}

export function toHeartRateSamples(records: Pick<HeartRateRecord, 'samples'>[], date: string): HeartRateSample[] {
  return records
    .flatMap((record) => record.samples)
    .filter((sample) => isOn(sample.time, date))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .map((sample) => ({ time: sample.time, bpm: sample.beatsPerMinute }));
}

type SleepRecord = Pick<SleepSessionRecord, 'startTime' | 'endTime' | 'stages'>;

// Longest session ending on the date, else on the day before.
export function toSleepSession(records: SleepRecord[], date: string): SleepSession | null {
  const night = longestEndingOn(records, date) ?? longestEndingOn(records, addDays(date, -1));
  if (!night) return null;
  const stages = [...(night.stages ?? [])]
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))
    .map(({ stage, startTime, endTime }) => ({ kind: STAGE_KINDS[stage] ?? 'unknown', start: startTime, end: endTime }));
  return { start: night.startTime, end: night.endTime, stages };
}

// Library SleepStageType values; any other number is unknown.
const STAGE_KINDS: Partial<Record<number, SleepStage['kind']>> = {
  1: 'awake',
  3: 'awake',
  4: 'light',
  5: 'deep',
  6: 'rem',
};

function longestEndingOn(records: SleepRecord[], date: string): SleepRecord | undefined {
  return records.filter((record) => isOn(record.endTime, date)).sort((a, b) => duration(b) - duration(a))[0];
}

const duration = (record: SleepRecord) => Date.parse(record.endTime) - Date.parse(record.startTime);

const isOn = (instant: string, date: string) => toLocalDate(new Date(instant)) === date;
