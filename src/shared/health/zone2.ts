import { toLocalDate } from './local-date';
import type { ActivityDay, HeartDay, HeartRateSample, Zone2Band } from './types';

// Library-free so every health source shares the same derivations (spec 04 Design).
const DEFAULT_AGE = 40; // labs age missing
const MAX_GAP_MS = 2 * 60_000; // AC 5

// HRmax = 220 − age; Zone 2 = 60–70 % of HRmax (AC 4).
export function zone2Band(age: number | null): Zone2Band {
  const max = 220 - (age ?? DEFAULT_AGE);
  return { minBpm: Math.round(max * 0.6), maxBpm: Math.round(max * 0.7) };
}

// Time after an in-band sample up to the next one, gaps over 2 min ignored (AC 5).
export function zone2Minutes(samples: HeartRateSample[], band: Zone2Band): number {
  const sorted = sortByTime(samples);
  let ms = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const gap = Date.parse(sorted[i].time) - Date.parse(prev.time);
    if (prev.bpm >= band.minBpm && prev.bpm <= band.maxBpm && gap > 0 && gap <= MAX_GAP_MS) ms += gap;
  }
  return Math.round(ms / 60_000);
}

// Resting comes only from resting readings, never from samples (u7 Q1).
export function heartDay(samples: HeartRateSample[]): HeartDay | null {
  if (samples.length === 0) return null;
  let [lowBpm, highBpm] = [Infinity, -Infinity];
  for (const { bpm } of samples) [lowBpm, highBpm] = [Math.min(lowBpm, bpm), Math.max(highBpm, bpm)];
  return { lowBpm, highBpm, restingBpm: null };
}

// Latest resting reading per local date onto days with heart data (u7 AC 8).
export function withResting(days: ActivityDay[], readings: HeartRateSample[]): ActivityDay[] {
  const latest = new Map<string, HeartRateSample>();
  for (const reading of readings) {
    const date = toLocalDate(new Date(reading.time));
    const seen = latest.get(date);
    if (!seen || Date.parse(reading.time) > Date.parse(seen.time)) latest.set(date, reading);
  }
  return days.map((day) => {
    const reading = latest.get(day.date);
    return day.heart && reading ? { ...day, heart: { ...day.heart, restingBpm: Math.round(reading.bpm) } } : day;
  });
}

export function sortByTime(samples: HeartRateSample[]): HeartRateSample[] {
  return [...samples].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
