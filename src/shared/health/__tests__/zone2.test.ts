import type { HeartRateSample } from '../types';
import { heartDay, zone2Band, zone2Minutes } from '../zone2';

const minute = (i: number, bpm: number): HeartRateSample => ({
  time: new Date(2026, 11, 3, 9, i).toISOString(),
  bpm,
});
const band = zone2Band(37);

describe('zone2Band', () => {
  test('AC 4 age 37 is 110 to 128', () => {
    expect(zone2Band(37)).toEqual({ minBpm: 110, maxBpm: 128 });
  });

  test('AC 4 null age is age 40', () => {
    expect(zone2Band(null)).toEqual(zone2Band(40));
    expect(zone2Band(40)).toEqual({ minBpm: 108, maxBpm: 126 });
  });
});

describe('zone2Minutes', () => {
  const steady = Array.from({ length: 11 }, (_, i) => minute(i, 120));

  test('AC 5 eleven in-band samples a minute apart are ten minutes', () => {
    expect(zone2Minutes(steady, band)).toBe(10);
  });

  test('AC 5 a gap over two minutes adds nothing', () => {
    expect(zone2Minutes([minute(0, 120), minute(5, 120)], band)).toBe(0);
    expect(zone2Minutes([minute(0, 120), minute(2, 120)], band)).toBe(2);
  });

  test('AC 5 an out-of-band earlier sample adds nothing', () => {
    expect(zone2Minutes([minute(0, 100), minute(1, 120)], band)).toBe(0);
    expect(zone2Minutes([minute(0, 129), minute(1, 120)], band)).toBe(0);
  });

  test('AC 5 band edges count', () => {
    expect(zone2Minutes([minute(0, 110), minute(1, 128), minute(2, 90)], band)).toBe(2);
  });

  test('AC 5 duplicates from two apps never count twice', () => {
    expect(zone2Minutes([...steady, ...steady], band)).toBe(10);
  });

  test('AC 5 unsorted input is sorted first', () => {
    expect(zone2Minutes([...steady].reverse(), band)).toBe(10);
  });

  test('AC 5 no samples is zero', () => {
    expect(zone2Minutes([], band)).toBe(0);
  });
});

describe('heartDay', () => {
  test('AC 6 no samples is null', () => {
    expect(heartDay([])).toBeNull();
  });

  test('AC 6 under twenty samples has no resting rate', () => {
    const samples = Array.from({ length: 19 }, (_, i) => minute(i, 60 + i));
    expect(heartDay(samples)).toEqual({ lowBpm: 60, highBpm: 78, restingBpm: null });
  });

  test('AC 6 resting is the 10th percentile, nearest rank', () => {
    const samples = Array.from({ length: 100 }, (_, i) => minute(i, 149 - i));
    expect(heartDay(samples)).toEqual({ lowBpm: 50, highBpm: 149, restingBpm: 59 });
  });

  test('AC 6 twenty samples take the second smallest', () => {
    const samples = Array.from({ length: 20 }, (_, i) => minute(i, 70 + i));
    expect(heartDay(samples)?.restingBpm).toBe(71);
  });
});
