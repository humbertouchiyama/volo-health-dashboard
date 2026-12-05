/** @jest-environment ./jest/time-zone-environment.js */
import type { ActivityDay, HeartRateSample } from '../types';
import { heartDay, withResting, zone2Band, zone2Minutes } from '../zone2';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js
setTimeZone('America/Sao_Paulo'); // volo-c1 u1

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

  test('Q1 heartDay never derives resting', () => {
    const samples = Array.from({ length: 40 }, (_, i) => minute(i, 50 + i));
    expect(heartDay(samples)).toEqual({ lowBpm: 50, highBpm: 89, restingBpm: null });
  });
});

describe('withResting', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
  const day = (date: string, heart = true): ActivityDay => ({
    date,
    steps: null,
    zone2Minutes: heart ? 0 : null,
    heart: heart ? { lowBpm: 50, highBpm: 120, restingBpm: null } : null,
  });

  test('AC 8 withResting puts the latest reading of the local day on heart', () => {
    const days = [day('2026-12-02'), day('2026-12-03')];
    const readings = [
      { time: at(3, 9), bpm: 56 },
      { time: at(3, 6), bpm: 58 },
      { time: at(1, 7), bpm: 60 },
    ];
    expect(withResting(days, readings).map((d) => d.heart?.restingBpm)).toEqual([null, 56]);
  });

  test('AC 8 a reading at 23:30 local counts on that local day', () => {
    const days = [day('2026-12-02'), day('2026-12-03')];
    // 23:30 in Sao Paulo is 02:30 UTC the next day.
    const readings = [{ time: at(2, 23, 30), bpm: 61 }];
    expect(readings[0].time.slice(0, 10)).toBe('2026-12-03');
    expect(withResting(days, readings).map((d) => d.heart?.restingBpm)).toEqual([61, null]);
  });

  test('AC 8 a day without heart samples stays heart null', () => {
    const result = withResting([day('2026-12-03', false)], [{ time: at(3, 7), bpm: 55 }]);
    expect(result[0].heart).toBeNull();
  });

  test('AC 8 readings are rounded', () => {
    expect(withResting([day('2026-12-03')], [{ time: at(3, 7), bpm: 55.6 }])[0].heart?.restingBpm).toBe(56);
  });

  test('AC 8 the input days are not changed', () => {
    const days = [day('2026-12-03')];
    withResting(days, [{ time: at(3, 7), bpm: 55 }]);
    expect(days[0].heart?.restingBpm).toBeNull();
  });
});
