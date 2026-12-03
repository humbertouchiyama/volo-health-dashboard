import type { HeartRateRecord, SleepSessionRecord } from 'react-native-health-connect';

import { toHeartRateSamples, toSleepSession } from '../health-connect-mapper';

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
  test('AC 2 flattens, sorts, renames and keeps only the requested local date', () => {
    const records = [
      heartRate([at(12, 3, 18), 80], [at(12, 3, 9), 61]),
      heartRate([at(12, 2, 23, 59), 50], [at(12, 3, 0, 0), 51], [at(12, 3, 0, 1), 52]),
      heartRate([at(12, 3, 23, 59), 90], [at(12, 4, 0, 0), 99]),
      heartRate([at(12, 3, 12), 70], [at(12, 3, 12), 71]),
    ];

    expect(toHeartRateSamples(records, '2026-12-03')).toEqual([
      { time: at(12, 3, 0, 0), bpm: 51 },
      { time: at(12, 3, 0, 1), bpm: 52 },
      { time: at(12, 3, 9), bpm: 61 },
      { time: at(12, 3, 12), bpm: 70 },
      { time: at(12, 3, 12), bpm: 71 },
      { time: at(12, 3, 18), bpm: 80 },
      { time: at(12, 3, 23, 59), bpm: 90 },
    ]);
  });

  test('no records gives no samples', () => {
    expect(toHeartRateSamples([], '2026-12-03')).toEqual([]);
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
    expect(toHeartRateSamples([heartRate([at(11, 1, 23, 30), 60], [at(11, 2, 0, 30), 61])], '2026-11-01')).toEqual([
      { time: at(11, 1, 23, 30), bpm: 60 },
    ]);
  });
});
