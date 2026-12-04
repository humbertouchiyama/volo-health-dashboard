import type { HeartRateRecord, SleepSessionRecord } from 'react-native-health-connect';

import {
  countDaysWithData,
  countWakeDates,
  toDistanceMeters,
  toHeartRateSamples,
  toSleepSession,
  toVo2Max,
  toWorkoutKind,
  toWorkouts,
  type SessionRecord,
} from '../health-connect-mapper';
import { zone2Band } from '../zone2';

// Local date parts, so the fixtures hold in any time zone.
const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

const heartRate = (...samples: [string, number][]): HeartRateRecord => ({
  recordType: 'HeartRate',
  startTime: samples[0][0],
  endTime: samples[samples.length - 1][0],
  samples: samples.map(([time, beatsPerMinute]) => ({ time, beatsPerMinute })),
});

const sleep = (startTime: string, endTime: string, stages?: SleepSessionRecord['stages']): SleepSessionRecord => ({
  recordType: 'SleepSession',
  startTime,
  endTime,
  ...(stages ? { stages } : {}),
});

describe('toHeartRateSamples', () => {
  test('AC 3 flattens, sorts and renames every sample with no date filter', () => {
    const records = [
      heartRate([at(12, 3, 18), 80], [at(12, 3, 9), 61]),
      heartRate([at(12, 2, 23, 59), 50], [at(12, 3, 0, 0), 51]),
      heartRate([at(12, 3, 23, 59), 90], [at(12, 4, 0, 0), 99]),
    ];

    expect(toHeartRateSamples(records)).toEqual([
      { time: at(12, 2, 23, 59), bpm: 50 },
      { time: at(12, 3, 0, 0), bpm: 51 },
      { time: at(12, 3, 9), bpm: 61 },
      { time: at(12, 3, 18), bpm: 80 },
      { time: at(12, 3, 23, 59), bpm: 90 },
      { time: at(12, 4, 0, 0), bpm: 99 },
    ]);
  });

  test('no records gives no samples', () => {
    expect(toHeartRateSamples([])).toEqual([]);
  });
});

describe('toSleepSession', () => {
  test.each([
    [0, 'unknown'],
    [1, 'awake'],
    [2, 'unknown'],
    [3, 'awake'],
    [4, 'light'],
    [5, 'deep'],
    [6, 'rem'],
    [42, 'unknown'],
  ])('AC 3 stage %i maps to %s', (stage, kind) => {
    const stages = [{ startTime: at(12, 3, 1), endTime: at(12, 3, 2), stage }];

    expect(toSleepSession([sleep(at(12, 2, 23), at(12, 3, 7), stages)], '2026-12-03')?.stages).toEqual([
      { kind, start: at(12, 3, 1), end: at(12, 3, 2) },
    ]);
  });

  test('AC 3 missing stages give an empty list', () => {
    expect(toSleepSession([sleep(at(12, 2, 23), at(12, 3, 7))], '2026-12-03')).toEqual({
      start: at(12, 2, 23),
      end: at(12, 3, 7),
      minutes: 480,
      stages: [],
    });
  });

  test('AC 3 stages come out sorted by start', () => {
    const stages = [
      { startTime: at(12, 3, 3), endTime: at(12, 3, 4), stage: 5 },
      { startTime: at(12, 2, 23), endTime: at(12, 3, 1), stage: 4 },
      { startTime: at(12, 3, 1), endTime: at(12, 3, 3), stage: 6 },
    ];

    const session = toSleepSession([sleep(at(12, 2, 23), at(12, 3, 4), stages)], '2026-12-03');

    expect(session?.stages.map((s) => s.kind)).toEqual(['light', 'rem', 'deep']);
  });

  const night = sleep(at(12, 2, 23), at(12, 3, 7));
  const nap = sleep(at(12, 3, 13), at(12, 3, 14));
  const yesterdayNight = sleep(at(12, 1, 22), at(12, 2, 6));
  const yesterdayNap = sleep(at(12, 2, 15), at(12, 2, 16));

  test('AC 4 a session from the previous evening belongs to this morning', () => {
    expect(toSleepSession([night], '2026-12-03')).toMatchObject({ start: night.startTime, end: night.endTime });
  });

  test('AC 4 the longest session ending that day wins over a nap', () => {
    expect(toSleepSession([nap, night, yesterdayNight], '2026-12-03')?.end).toBe(night.endTime);
  });

  test('AC 4 with none ending that day the previous day is picked', () => {
    expect(toSleepSession([yesterdayNap, yesterdayNight], '2026-12-03')?.end).toBe(yesterdayNight.endTime);
  });

  test('AC 4 with neither there is no session', () => {
    const older = sleep(at(11, 30, 23), at(12, 1, 7));
    const later = sleep(at(12, 3, 23), at(12, 4, 7));

    expect(toSleepSession([older, later], '2026-12-03')).toBeNull();
    expect(toSleepSession([], '2026-12-03')).toBeNull();
  });

  test('AC 11 the previous day is found by calendar next to a clock change', () => {
    const before = sleep(at(10, 31, 22), at(11, 1, 0, 30));

    expect(toSleepSession([before], '2026-11-02')?.end).toBe(before.endTime);
    expect(toSleepSession([before], '2026-11-03')).toBeNull();
  });
});

describe('toSleepSession minutes', () => {
  test('AC 11 minutes are rounded from the instants', () => {
    const night = sleep(at(12, 2, 22, 48), new Date(2026, 11, 3, 6, 0, 29).toISOString());
    expect(toSleepSession([night], '2026-12-03')?.minutes).toBe(432);
  });
});

describe('toWorkoutKind', () => {
  test.each([
    [56, 'run'],
    [57, 'run'],
    [8, 'ride'],
    [9, 'ride'],
    [79, 'walk'],
    [37, 'hike'],
    [73, 'swim'],
    [74, 'swim'],
    [70, 'strength'],
    [81, 'strength'],
    [36, 'interval'],
    [83, 'yoga'],
    [999, 'other'],
    [0, 'other'],
  ])('AC 7 exercise type %i is %s', (type, kind) => {
    expect(toWorkoutKind(type)).toBe(kind);
  });
});

describe('toWorkouts', () => {
  const band = zone2Band(37);
  const session = (startTime: string, endTime: string, extra: Partial<SessionRecord> = {}): SessionRecord => ({
    startTime,
    endTime,
    exerciseType: 8,
    ...extra,
  });
  const everyMinute = (from: Date, count: number, bpm: number) =>
    Array.from({ length: count }, (_, i) => ({ time: new Date(from.getTime() + i * 60_000).toISOString(), bpm }));

  test('AC 7 one session maps every field', () => {
    const record = session(at(12, 3, 7), at(12, 3, 7, 45), {
      title: 'Zone 2 ride',
      metadata: { id: 'hc-1' },
      segments: [
        { startTime: at(12, 3, 7), endTime: at(12, 3, 7, 10), segmentType: 1, repetitions: 0 },
        { startTime: at(12, 3, 7, 10), endTime: at(12, 3, 7, 20), segmentType: 1, repetitions: 0 },
        { startTime: at(12, 3, 7, 20), endTime: at(12, 3, 7, 30), segmentType: 2, repetitions: 0 },
      ],
    });
    const samples = [
      ...everyMinute(new Date(2026, 11, 3, 6, 50), 5, 70), // before the session
      ...everyMinute(new Date(2026, 11, 3, 7, 0), 11, 120),
      ...everyMinute(new Date(2026, 11, 3, 7, 11), 10, 150),
    ];

    expect(toWorkouts([record], samples, band)).toEqual([
      {
        id: 'hc-1',
        kind: 'ride',
        title: 'Zone 2 ride',
        date: '2026-12-03',
        start: at(12, 3, 7),
        end: at(12, 3, 7, 45),
        minutes: 45,
        avgBpm: Math.round((11 * 120 + 10 * 150) / 21),
        zone2Minutes: 11,
        exerciseCount: 2,
      },
    ]);
  });

  test('AC 7 no segments, no title, no metadata', () => {
    const [workout] = toWorkouts([session(at(12, 3, 7), at(12, 3, 7, 30))], [], band);
    expect(workout).toMatchObject({ id: at(12, 3, 7), title: null, exerciseCount: null });
  });

  test('AC 7 no samples inside gives null heart values', () => {
    const samples = everyMinute(new Date(2026, 11, 3, 9), 5, 120);
    expect(toWorkouts([session(at(12, 3, 7), at(12, 3, 7, 30))], samples, band)[0]).toMatchObject({
      avgBpm: null,
      zone2Minutes: null,
    });
  });

  test('AC 7 no heart-rate grant gives null heart values', () => {
    const samples = everyMinute(new Date(2026, 11, 3, 7), 5, 120);
    expect(toWorkouts([session(at(12, 3, 7), at(12, 3, 7, 30))], samples, null)[0]).toMatchObject({
      avgBpm: null,
      zone2Minutes: null,
    });
  });

  test('AC 7 watch and phone copies become one, the longer kept', () => {
    const watch = session(at(12, 3, 7), at(12, 3, 7, 45), { metadata: { id: 'watch' } });
    const phone = session(at(12, 3, 7, 2), at(12, 3, 7, 40), { metadata: { id: 'phone' } });
    expect(toWorkouts([phone, watch], [], band).map((w) => w.id)).toEqual(['watch']);
  });

  test('AC 7 a small overlap keeps both, newest first', () => {
    const first = session(at(12, 3, 7), at(12, 3, 8), { metadata: { id: 'a' } });
    const second = session(at(12, 3, 7, 50), at(12, 3, 8, 50), { metadata: { id: 'b' } });
    expect(toWorkouts([first, second], [], band).map((w) => w.id)).toEqual(['b', 'a']);
  });

  test('AC 11 a session over midnight belongs to its start day', () => {
    const [workout] = toWorkouts([session(at(12, 2, 23, 30), at(12, 3, 0, 30))], [], band);
    expect(workout).toMatchObject({ date: '2026-12-02', minutes: 60 });
  });
});

describe('toVo2Max', () => {
  test('AC 8 the latest reading, rounded to 0.1, on its local date', () => {
    const records = [
      { time: at(11, 20, 8), vo2MillilitersPerMinuteKilogram: 40.04 },
      { time: at(12, 1, 23, 30), vo2MillilitersPerMinuteKilogram: 42.36 },
      { time: at(11, 28, 8), vo2MillilitersPerMinuteKilogram: 41 },
    ];
    expect(toVo2Max(records)).toEqual({ value: 42.4, date: '2026-12-01' });
  });

  test('AC 8 no reading is null', () => {
    expect(toVo2Max([])).toBeNull();
  });
});

describe('toDistanceMeters', () => {
  const length = (inMeters: number) => ({ inMeters, inKilometers: 0, inMiles: 0, inInches: 0, inFeet: 0 });

  test('AC 7 rounds metres when an app wrote data', () => {
    expect(toDistanceMeters({ DISTANCE: length(5200.4), dataOrigins: ['x'] })).toBe(5200);
  });

  test('AC 7 no data origin is null', () => {
    expect(toDistanceMeters({ DISTANCE: length(0), dataOrigins: [] })).toBeNull();
  });
});

describe('counts', () => {
  const group = <T extends object>(result: T) => ({
    startTime: '2026-12-03T00:00',
    endTime: '2026-12-04T00:00',
    result,
  });

  test('AC 12 days with data skip empty buckets', () => {
    const steps = (count: number, origins: string[]) => group({ COUNT_TOTAL: count, dataOrigins: origins });
    expect(countDaysWithData([steps(1, ['a']), steps(0, []), steps(1, ['b', 'c'])])).toBe(2);
  });

  // Shape seen on an Android 14 emulator: a grouped bucket has data and no origins.
  test('AC 12 a step bucket with a total and no origins counts', () => {
    expect(countDaysWithData([group({ COUNT_TOTAL: 4321, dataOrigins: [] })])).toBe(1);
  });

  test('AC 12 a heart bucket with measurements and no origins counts', () => {
    const heart = (count: number) => group({ BPM_AVG: 0, BPM_MAX: 0, BPM_MIN: 0, MEASUREMENTS_COUNT: count, dataOrigins: [] });
    expect(countDaysWithData([heart(10), heart(0)])).toBe(1);
  });

  test('AC 12 sleep counts distinct local wake dates', () => {
    expect(
      countWakeDates([
        sleep(at(12, 2, 23), at(12, 3, 6)),
        sleep(at(12, 3, 13), at(12, 3, 14)),
        sleep(at(12, 1, 23), at(12, 2, 6)),
      ]),
    ).toBe(2);
  });
});
