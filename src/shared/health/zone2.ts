import type { HeartDay, HeartRateSample, Zone2Band } from './types';

// Library-free so every health source shares the same derivations (spec 04 Design).
const DEFAULT_AGE = 40; // labs age missing
const MAX_GAP_MS = 2 * 60_000; // AC 5
const RESTING_MIN_SAMPLES = 20; // AC 6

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

// Resting = 10th percentile, nearest rank; null under 20 samples (AC 6).
export function heartDay(samples: HeartRateSample[]): HeartDay | null {
  if (samples.length === 0) return null;
  const bpms = samples.map((sample) => sample.bpm).sort((a, b) => a - b);
  const restingBpm = bpms.length < RESTING_MIN_SAMPLES ? null : bpms[Math.ceil(0.1 * bpms.length) - 1];
  return { lowBpm: bpms[0], highBpm: bpms[bpms.length - 1], restingBpm };
}

export function sortByTime(samples: HeartRateSample[]): HeartRateSample[] {
  return [...samples].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
