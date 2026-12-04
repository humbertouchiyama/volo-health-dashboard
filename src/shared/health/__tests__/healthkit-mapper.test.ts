/** @jest-environment ./jest/time-zone-environment.js */
import {
  pickNight,
  toActivityDays,
  toDayTotals,
  toHeartSamples,
  toSleepNights,
  toVo2Max,
  toWorkouts,
  type SleepRecord,
  type WorkoutRecord,
} from '../healthkit-mapper';
import { zone2Band } from '../zone2';

const band = zone2Band(37); // 110–128
const at = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min);
const iso = (d: number, h: number, min = 0) => at(d, h, min).toISOString();

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

function inTimeZone(zone: string) {
  beforeAll(() => setTimeZone(zone));
  afterAll(() => setTimeZone(undefined));
}

const workout = (overrides: Partial<WorkoutRecord> = {}): WorkoutRecord => ({
  uuid: 'w1',
  workoutActivityType: 37,
  startDate: at(3, 8),
  endDate: at(3, 8, 31),
  metadata: {},
  ...overrides,
});

const sleep = (value: number, from: Date, to: Date, bundleIdentifier: string): SleepRecord => ({
  value,
  startDate: from,
  endDate: to,
  sourceRevision: { source: { bundleIdentifier } },
});

describe('toDayTotals', () => {
  it('AC 4: fills the dates, null without bucket or sum, rounds', () => {
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03'];
    const totals = toDayTotals(
      [
        { startDate: at(2, 0), sumQuantity: { unit: 'count', quantity: 8123.4 } },
        { startDate: at(3, 0) },
      ],
      dates,
      'sum',
    );
    expect([...totals.values()]).toEqual([null, 8123, null]);
    expect([...totals.keys()]).toEqual(dates);
  });

  describe('Asia/Tokyo', () => {
    inTimeZone('Asia/Tokyo');
    it('AC 5: a bucket at local midnight maps to its local date', () => {
      const totals = toDayTotals(
        [{ startDate: new Date(2026, 11, 3), averageQuantity: { unit: 'count/min', quantity: 61 } }],
        ['2026-12-02', '2026-12-03'],
        'average',
      );
      expect(totals.get('2026-12-03')).toBe(61);
      expect(totals.get('2026-12-02')).toBeNull();
    });
  });
});

describe('toActivityDays', () => {
  it('AC 6: null heart without samples; an in-band pair across midnight counts for the earlier day', () => {
    const samples = toHeartSamples([
      { startDate: at(3, 0, 0), quantity: 120 },
      { startDate: at(2, 23, 59), quantity: 120 },
      { startDate: at(3, 0, 1), quantity: 90 },
    ]);
    expect(samples.map((s) => s.time)).toEqual([iso(2, 23, 59), iso(3, 0, 0), iso(3, 0, 1)]);
    const steps = new Map([['2026-12-02', 500]]);
    const days = toActivityDays(['2026-12-01', '2026-12-02', '2026-12-03'], steps, samples, band);
    expect(days[0]).toEqual({ date: '2026-12-01', steps: null, zone2Minutes: null, heart: null });
    expect(days[1]).toEqual({
      date: '2026-12-02',
      steps: 500,
      zone2Minutes: 1,
      heart: { lowBpm: 120, highBpm: 120, restingBpm: null },
    });
    expect(days[2].zone2Minutes).toBe(1);
    expect(days[2].heart).toEqual({ lowBpm: 90, highBpm: 120, restingBpm: null });
  });
});

describe('toWorkouts', () => {
  it('AC 7: kind table', () => {
    const table: [number, string][] = [
      [37, 'run'],
      [13, 'ride'],
      [52, 'walk'],
      [24, 'hike'],
      [46, 'swim'],
      [50, 'strength'],
      [20, 'strength'],
      [63, 'interval'],
      [57, 'yoga'],
      [999, 'other'],
    ];
    for (const [type, kind] of table) {
      expect(toWorkouts([workout({ workoutActivityType: type })], [], band)[0].kind).toBe(kind);
    }
  });

  it('AC 7: every field', () => {
    const samples = toHeartSamples([
      { startDate: at(3, 7, 59), quantity: 200 },
      { startDate: at(3, 8, 0), quantity: 120 },
      { startDate: at(3, 8, 1), quantity: 130 },
      { startDate: at(3, 8, 31), quantity: 200 },
    ]);
    const [full] = toWorkouts(
      [workout({ totalDistance: { quantity: 5200.4, unit: 'meters' }, metadata: { HKWorkoutBrandName: 'Easy run' } })],
      samples,
      band,
    );
    expect(full).toEqual({
      id: 'w1',
      kind: 'run',
      title: 'Easy run',
      date: '2026-12-03',
      start: iso(3, 8),
      end: iso(3, 8, 31),
      minutes: 31,
      distanceMeters: 5200,
      avgBpm: 125,
      zone2Minutes: 1,
      exerciseCount: null,
    });
    const [bare] = toWorkouts([workout()], [], band);
    expect(bare).toMatchObject({ title: null, distanceMeters: null, avgBpm: null, zone2Minutes: null, exerciseCount: null });
  });

  it('AC 10, AC 7: date of a midnight-crossing workout, dedupe, newest first', () => {
    const result = toWorkouts(
      [
        workout({ uuid: 'late', startDate: at(2, 23, 30), endDate: at(3, 0, 30) }),
        workout({ uuid: 'phone', startDate: at(3, 7, 5), endDate: at(3, 7, 40) }),
        workout({ uuid: 'watch', startDate: at(3, 7), endDate: at(3, 7, 45) }),
      ],
      [],
      band,
    );
    expect(result.map((w) => w.id)).toEqual(['watch', 'late']);
    expect(result[1].date).toBe('2026-12-02');
  });
});

describe('toSleepNights', () => {
  const WATCH = 'com.apple.health.watch';
  const PHONE = 'com.apple.health.phone';

  it('AC 9: one source per night, inBed ignored, rounded minutes', () => {
    const nights = toSleepNights([
      sleep(0, at(1, 22), at(2, 7), PHONE),
      sleep(3, at(1, 23), at(2, 1), WATCH),
      sleep(4, at(2, 1), at(2, 3), WATCH),
      sleep(5, at(2, 3), at(2, 5), WATCH),
      sleep(2, at(2, 5), at(2, 5, 10), WATCH),
      sleep(1, at(1, 23, 30), at(2, 4), PHONE),
      sleep(1, new Date(2026, 11, 2, 23, 0, 20), at(3, 6), PHONE),
    ]);
    expect(nights).toHaveLength(2);
    expect(nights[0]).toEqual({
      start: iso(1, 23),
      end: iso(2, 5, 10),
      minutes: 370,
      stages: [
        { kind: 'light', start: iso(1, 23), end: iso(2, 1) },
        { kind: 'deep', start: iso(2, 1), end: iso(2, 3) },
        { kind: 'rem', start: iso(2, 3), end: iso(2, 5) },
        { kind: 'awake', start: iso(2, 5), end: iso(2, 5, 10) },
      ],
    });
    expect(nights[1].minutes).toBe(420);
    expect(nights[1].stages).toEqual([{ kind: 'unknown', start: new Date(2026, 11, 2, 23, 0, 20).toISOString(), end: iso(3, 6) }]);
  });

  it('AC 9: a cluster with no asleep sample is not a night', () => {
    const nights = toSleepNights([sleep(1, at(1, 23), at(2, 6), PHONE), sleep(2, at(3, 9), at(3, 9, 5), WATCH)]);
    expect(nights.map((n) => n.minutes)).toEqual([420]);
    expect(pickNight(nights, '2026-12-03')?.minutes).toBe(420);
  });

  it('AC 9: a tie goes to the smaller id', () => {
    const [night] = toSleepNights([sleep(1, at(2, 23, 30), at(3, 6, 30), 'b.app'), sleep(1, at(2, 23), at(3, 6), 'a.app')]);
    expect(night).toMatchObject({ start: iso(2, 23), end: iso(3, 6), minutes: 420 });
    expect(night.stages).toHaveLength(1);
  });

  it('AC 9: blocks 90 min apart are two nights; pickNight picks today, else yesterday, else null', () => {
    const nights = toSleepNights([
      sleep(1, at(2, 13), at(2, 14), PHONE),
      sleep(1, at(2, 15, 30), at(2, 16), PHONE),
      sleep(1, at(1, 23), at(2, 6), PHONE),
    ]);
    expect(nights.map((n) => n.minutes)).toEqual([420, 60, 30]);
    expect(pickNight(nights, '2026-12-02')?.minutes).toBe(420);
    expect(pickNight(nights, '2026-12-03')?.minutes).toBe(420);
    expect(pickNight(nights, '2026-12-04')).toBeNull();
    const today = toSleepNights([sleep(1, at(3, 13), at(3, 14), PHONE), sleep(1, at(1, 23), at(2, 6), PHONE)]);
    expect(pickNight(today, '2026-12-03')?.minutes).toBe(60);
  });
});

describe('toVo2Max', () => {
  it('AC 8: null when empty, newest reading to 0.1', () => {
    expect(toVo2Max([])).toBeNull();
    expect(
      toVo2Max([
        { startDate: at(3, 9), quantity: 43.04 },
        { startDate: at(1, 9), quantity: 41.26 },
      ]),
    ).toEqual({ value: 43, date: '2026-12-03' });
    expect(toVo2Max([{ startDate: at(1, 9), quantity: 41.26 }])).toEqual({ value: 41.3, date: '2026-12-01' });
  });

  describe('Asia/Tokyo', () => {
    inTimeZone('Asia/Tokyo');
    it('AC 10: the date is local', () => {
      expect(toVo2Max([{ startDate: new Date('2026-12-02T16:00:00Z'), quantity: 40 }])?.date).toBe('2026-12-03');
    });
  });
});
