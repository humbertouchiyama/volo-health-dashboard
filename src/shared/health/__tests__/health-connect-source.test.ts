/** @jest-environment ./jest/time-zone-environment.js */
import {
  aggregateGroupByPeriod,
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  revokeAllPermissions,
  type AggregationGroupResult,
  type ExerciseSessionRecord,
  type HeartRateRecord,
  type RestingHeartRateRecord,
  type SleepSessionRecord,
  type Vo2MaxRecord,
} from 'react-native-health-connect';

import { memoryConnectionStore, type ConnectionStore } from '../connection-store';
import { FakeSource } from '../fake-source';
import { toStepDays } from '../health-connect-mapper';
import { HealthConnectSource } from '../health-connect-source';
import { HealthSourceError } from '../health-repository';
import { DISCONNECT_FAILED, HEALTH_DATA_TYPES, READ_FAILED, type HealthWeek, type HealthWeekResult } from '../types';
import { zone2Band } from '../zone2';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js
const FILE_ZONE = 'America/Sao_Paulo'; // volo-c1 u1
setTimeZone(FILE_ZONE);

jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
  getSdkStatus: jest.fn(),
  initialize: jest.fn(),
  getGrantedPermissions: jest.fn(),
  requestPermission: jest.fn(),
  aggregateGroupByPeriod: jest.fn(),
  aggregateRecord: jest.fn(),
  readRecords: jest.fn(),
  openHealthConnectSettings: jest.fn(),
  revokeAllPermissions: jest.fn(),
}));

const length = (inMeters: number) => ({ inMeters, inKilometers: 0, inMiles: 0, inInches: 0, inFeet: 0 });

const mocked = {
  getSdkStatus: jest.mocked(getSdkStatus),
  initialize: jest.mocked(initialize),
  getGrantedPermissions: jest.mocked(getGrantedPermissions),
  requestPermission: jest.mocked(requestPermission),
  aggregateGroupByPeriod: jest.mocked(aggregateGroupByPeriod),
  aggregateRecord: jest.mocked(aggregateRecord) as unknown as jest.Mock<
    Promise<{ DISTANCE: ReturnType<typeof length>; dataOrigins: string[] }>,
    [unknown]
  >,
  openHealthConnectSettings: jest.mocked(openHealthConnectSettings),
  revokeAllPermissions: jest.mocked(revokeAllPermissions),
  // The native side sends pageToken: null on the last page, which the library type omits.
  readRecords: jest.mocked(readRecords) as unknown as jest.Mock<
    Promise<{ records: unknown[]; pageToken?: string | null }>,
    [string, { timeRangeFilter: unknown; pageToken?: string }]
  >,
};

const read = <T extends string>(recordType: T) => ({ accessType: 'read', recordType }) as const;
const STEPS_READ = read('Steps');
const HEART_RATE_READ = read('HeartRate');
const RESTING_READ = read('RestingHeartRate');
const SLEEP_READ = read('SleepSession');
const EXERCISE_READ = read('ExerciseSession');
const DISTANCE_READ = read('Distance');
const VO2_READ = read('Vo2Max');
const ALL_READS = [STEPS_READ, HEART_RATE_READ, RESTING_READ, SLEEP_READ, EXERCISE_READ, DISTANCE_READ, VO2_READ];

const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

const between = (start: Date, end: Date) => ({
  operator: 'between',
  startTime: start.toISOString(),
  endTime: end.toISOString(),
});

const heartRate = (...samples: [string, number][]): HeartRateRecord => ({
  recordType: 'HeartRate',
  startTime: samples[0][0],
  endTime: samples[samples.length - 1][0],
  samples: samples.map(([time, beatsPerMinute]) => ({ time, beatsPerMinute })),
});

const night = (startTime: string, endTime: string): SleepSessionRecord => ({
  recordType: 'SleepSession',
  startTime,
  endTime,
});

const session = (startTime: string, endTime: string, exerciseType = 56): ExerciseSessionRecord => ({
  recordType: 'ExerciseSession',
  startTime,
  endTime,
  exerciseType,
});

const vo2 = (time: string, value: number): Vo2MaxRecord => ({
  recordType: 'Vo2Max',
  time,
  vo2MillilitersPerMinuteKilogram: value,
  measurementMethod: 0,
});

const resting = (time: string, beatsPerMinute: number): RestingHeartRateRecord => ({
  recordType: 'RestingHeartRate',
  time,
  beatsPerMinute,
});

type Records = {
  HeartRate?: HeartRateRecord[];
  RestingHeartRate?: RestingHeartRateRecord[];
  SleepSession?: SleepSessionRecord[];
  ExerciseSession?: ExerciseSessionRecord[];
  Vo2Max?: Vo2MaxRecord[];
};

function givenRecords(records: Records) {
  mocked.readRecords.mockImplementation(async (type) => ({
    records: records[type as keyof Records] ?? [],
    pageToken: null,
  }));
}

const callsOf = (type: string) => mocked.readRecords.mock.calls.filter(([t]) => t === type);

const b = (day: string, count: number, origins: string[] = ['com.app']): AggregationGroupResult<'Steps'> => ({
  startTime: `${day}T00:00`,
  endTime: `${day}T23:59`,
  result: { COUNT_TOTAL: count, dataOrigins: origins },
});

const dates = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];

// Samples a minute apart from a local time.
const run = (month: number, day: number, hour: number, minute: number, count: number, bpm: number) =>
  heartRate(
    ...Array.from(
      { length: count },
      (_, i) => [new Date(2026, month - 1, day, hour, minute + i).toISOString(), bpm] as [string, number],
    ),
  );

function weekOf(result: HealthWeekResult): HealthWeek {
  if (result.status === 'permissionDenied') throw new Error('expected a week');
  return result.data;
}

describe('toStepDays', () => {
  test('fills missing days with 0 and keeps date order', () => {
    const out = toStepDays([b('2026-12-03', 6482), b('2026-11-27', 7421)], dates);
    expect(out.map((d) => d.count)).toEqual([7421, 0, 0, 0, 0, 0, 6482]);
    expect(out.map((d) => d.date)).toEqual(dates);
    expect(out[1].hasData).toBe(false);
  });

  test('empty origins is no data; float counts round; outside buckets ignored', () => {
    const out = toStepDays([b('2026-12-02', 0, []), b('2026-12-03', 6482.0), b('2026-12-04', 99)], dates);
    expect(out[5]).toEqual({ date: '2026-12-02', count: 0, hasData: false });
    expect(out[6]).toEqual({ date: '2026-12-03', count: 6482, hasData: true });
    expect(toStepDays([b('2026-12-03', 6481.6)], dates)[6].count).toBe(6482);
  });

  test('a total with no origins is data (grouped bucket on Android 14)', () => {
    expect(toStepDays([b('2026-12-03', 4321, [])], dates)[6]).toEqual({ date: '2026-12-03', count: 4321, hasData: true });
  });

  test('HealthSourceError carries reason and safe message', () => {
    const e = new HealthSourceError('notInstalled');
    expect(e).toBeInstanceOf(Error);
    expect(e.reason).toBe('notInstalled');
    expect(e.message).toBe('Health Connect is not installed on this phone. Install it from the Play Store, then try again.');
    expect(new HealthSourceError('updateRequired').message).toBe(
      'Install or update Health Connect from the Play Store, then try again.',
    );
    expect(new HealthSourceError('unsupported').message).toBe('This device has no health data store.');
  });
});

describe('HealthConnectSource', () => {
  const now = () => new Date(2026, 11, 3, 18, 30);
  const source = (store: ConnectionStore = memoryConnectionStore()) => new HealthConnectSource({ now, store });

  beforeEach(() => {
    jest.resetAllMocks();
    mocked.getSdkStatus.mockResolvedValue(3);
    mocked.initialize.mockResolvedValue(true);
    mocked.getGrantedPermissions.mockResolvedValue(ALL_READS);
    mocked.requestPermission.mockResolvedValue(ALL_READS);
    mocked.aggregateGroupByPeriod.mockResolvedValue([]);
    mocked.aggregateRecord.mockResolvedValue({ DISTANCE: length(0), dataOrigins: [] });
    mocked.revokeAllPermissions.mockResolvedValue({ revoked: true } as never);
    givenRecords({});
  });

  const expectNoReads = () => {
    expect(mocked.initialize).not.toHaveBeenCalled();
    expect(mocked.getGrantedPermissions).not.toHaveBeenCalled();
    expect(mocked.requestPermission).not.toHaveBeenCalled();
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
    expect(mocked.readRecords).not.toHaveBeenCalled();
  };

  describe('AC 1 access', () => {
    test.each([
      [1, 'notInstalled'],
      [2, 'updateRequired'],
      [0, 'notInstalled'],
      [null, 'notInstalled'], // null: the status call rejects
    ] as const)('status %s gives %s from both calls with no initialize or prompt', async (status, expected) => {
      if (status === null) mocked.getSdkStatus.mockRejectedValue(new Error('x'));
      else mocked.getSdkStatus.mockResolvedValue(status);

      await expect(source().getAccess()).resolves.toEqual({ status: expected });
      await expect(source().requestAccess()).resolves.toEqual({ status: expected });
      expectNoReads();
    });

    test('none of the seven reads granted is denied', async () => {
      const writes = [{ accessType: 'write', recordType: 'Steps' } as const];
      mocked.getGrantedPermissions.mockResolvedValue(writes);
      mocked.requestPermission.mockResolvedValue(writes);
      await expect(source().getAccess()).resolves.toEqual({ status: 'denied' });
      await expect(source().requestAccess()).resolves.toEqual({ status: 'denied' });
    });

    test('granted lists exactly the granted types in contract order', async () => {
      const some = [SLEEP_READ, RESTING_READ, read('BloodPressure'), STEPS_READ];
      mocked.getGrantedPermissions.mockResolvedValue(some);
      mocked.requestPermission.mockResolvedValue(some);
      const granted = { status: 'granted', types: ['steps', 'restingHeartRate', 'sleep'], pastData: 'offered' };
      await expect(source().getAccess()).resolves.toEqual(granted);
      await expect(source().requestAccess()).resolves.toEqual(granted);
    });

    test('AC 2 all seven granted in contract order, restingHeartRate included, pastData offered', async () => {
      await expect(source().getAccess()).resolves.toEqual({
        status: 'granted',
        types: ['steps', 'heartRate', 'restingHeartRate', 'sleep', 'workouts', 'distance', 'vo2Max'],
        pastData: 'offered',
      });
    });
  });

  test('AC 1 requestAccess with no argument asks for exactly the seven reads', async () => {
    await source().requestAccess();
    expect(mocked.requestPermission).toHaveBeenCalledTimes(1);
    expect(mocked.requestPermission).toHaveBeenCalledWith(ALL_READS);
  });

  test.each([
    [1, 'notInstalled'],
    [2, 'updateRequired'],
  ] as const)('reads with status %i reject HealthSourceError %s before any other call', async (status, reason) => {
    mocked.getSdkStatus.mockResolvedValue(status);
    for (const call of [() => source().getWeek({ age: 37 }), () => source().getHistoryCount('steps')]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HealthSourceError);
      expect(error).toMatchObject({ reason });
    }
    expectNoReads();
  });

  test('initialize runs once over two calls', async () => {
    const s = source();
    await s.getWeek({ age: 37 });
    await s.getWeek({ age: 37 });
    expect(mocked.initialize).toHaveBeenCalledTimes(1);
  });

  test('initialize resolving false rejects, and a later call tries again', async () => {
    mocked.initialize.mockResolvedValueOnce(false);
    const s = source();
    await expect(s.getWeek({ age: 37 })).rejects.toThrow(Error);
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();

    await expect(s.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'empty' });
    expect(mocked.initialize).toHaveBeenCalledTimes(2);
  });

  describe('AC 3 the week', () => {
    test('seven local days ending today; a day without origins is null', async () => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-27', 7421), b('2026-12-02', 0, []), b('2026-12-03', 6482)]);

      const week = weekOf(await source().getWeek({ age: 37 }));

      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledWith({
        recordType: 'Steps',
        timeRangeFilter: between(new Date(2026, 10, 27), new Date(2026, 11, 4)),
        timeRangeSlicer: { period: 'DAYS', length: 1 },
      });
      expect(week.today).toBe('2026-12-03');
      expect(week.days.map((d) => d.date)).toEqual(dates);
      expect(week.days.map((d) => d.steps)).toEqual([7421, null, null, null, null, null, 6482]);
    });

    test('heart rate reads from local midnight one day before day 1 to midnight after today', async () => {
      await source().getWeek({ age: 37 });
      expect(callsOf('HeartRate')).toStrictEqual([
        ['HeartRate', { timeRangeFilter: between(new Date(2026, 10, 26), new Date(2026, 11, 4)) }],
      ]);
    });

    describe('America/Los_Angeles', () => {
      beforeAll(() => setTimeZone('America/Los_Angeles'));
      afterAll(() => setTimeZone(FILE_ZONE));

      test('DST week keeps seven consecutive calendar days', async () => {
        expect([new Date(2026, 9, 28).getTimezoneOffset(), new Date(2026, 10, 3).getTimezoneOffset()]).toEqual([420, 480]);
        mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-03', 100)]);

        const result = await new HealthConnectSource({
          now: () => new Date(2026, 10, 3, 0, 30),
          store: memoryConnectionStore(),
        }).getWeek({ age: 37 });

        expect(mocked.aggregateGroupByPeriod.mock.calls[0][0].timeRangeFilter).toEqual(
          between(new Date(2026, 9, 28), new Date(2026, 10, 4)),
        );
        const week = weekOf(result);
        expect(week.today).toBe('2026-11-03');
        expect(week.days.map((d) => d.date)).toEqual([
          '2026-10-28',
          '2026-10-29',
          '2026-10-30',
          '2026-10-31',
          '2026-11-01',
          '2026-11-02',
          '2026-11-03',
        ]);
      });
    });

    describe('America/Santiago', () => {
      beforeAll(() => setTimeZone('America/Santiago'));
      afterAll(() => setTimeZone(FILE_ZONE));

      test('a step window never starts on a skipped midnight', async () => {
        expect(new Date(2026, 8, 6).getHours()).toBe(1);
        await new HealthConnectSource({ now: () => new Date(2026, 8, 12, 12), store: memoryConnectionStore() }).getWeek({
          age: 37,
        });

        const { startTime } = mocked.aggregateGroupByPeriod.mock.calls[0][0].timeRangeFilter as { startTime: string };
        expect(startTime).toBe(new Date(2026, 8, 5).toISOString());
      });
    });
  });

  describe('AC 6 AC 11 heart days', () => {
    test('samples fill each day; a day without samples is null; band and readAt echoed', async () => {
      givenRecords({
        HeartRate: [run(12, 1, 9, 0, 11, 120), run(12, 3, 7, 0, 25, 60 + 0)],
      });

      const week = weekOf(await source().getWeek({ age: 37 }));

      expect(week.zone2Band).toEqual(zone2Band(37));
      expect(week.readAt).toBe(now().toISOString());
      expect(week.days[4]).toEqual({
        date: '2026-12-01',
        steps: null,
        zone2Minutes: 10,
        heart: { lowBpm: 120, highBpm: 120, restingBpm: null },
      });
      expect(week.days[6]).toMatchObject({ zone2Minutes: 0, heart: { lowBpm: 60, highBpm: 60, restingBpm: null } });
      expect(week.days[5]).toEqual({ date: '2026-12-02', steps: null, zone2Minutes: null, heart: null });
    });

    test('an in-band 23:59 and 00:00 pair adds one minute to the earlier day', async () => {
      givenRecords({ HeartRate: [heartRate([at(12, 1, 23, 59), 120], [at(12, 2, 0, 0), 90])] });

      const week = weekOf(await source().getWeek({ age: 37 }));

      expect(week.days[4]).toMatchObject({ date: '2026-12-01', zone2Minutes: 1 });
      expect(week.days[5]).toMatchObject({ date: '2026-12-02', zone2Minutes: 0, heart: { lowBpm: 90 } });
    });

    test('samples before day 1 count for no day', async () => {
      givenRecords({ HeartRate: [heartRate([at(11, 26, 23, 59), 120])] });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.days.every((d) => d.heart === null)).toBe(true);
    });
  });

  describe('AC 7 workouts', () => {
    test('distance from aggregateRecord over the session window', async () => {
      givenRecords({ ExerciseSession: [session(at(11, 29, 8), at(11, 29, 8, 31))] });
      mocked.aggregateRecord.mockResolvedValue({ DISTANCE: length(5200.4), dataOrigins: ['x'] });

      const week = weekOf(await source().getWeek({ age: 37 }));

      expect(week.workouts).toEqual([
        expect.objectContaining({ kind: 'run', date: '2026-11-29', minutes: 31, distanceMeters: 5200 }),
      ]);
      expect(mocked.aggregateRecord).toHaveBeenCalledWith({
        recordType: 'Distance',
        timeRangeFilter: { operator: 'between', startTime: at(11, 29, 8), endTime: at(11, 29, 8, 31) },
      });
      expect(callsOf('ExerciseSession')).toStrictEqual([
        ['ExerciseSession', { timeRangeFilter: between(new Date(2026, 10, 27), new Date(2026, 11, 4)) }],
      ]);
    });

    test('no distance grant is null with no aggregate call', async () => {
      mocked.getGrantedPermissions.mockResolvedValue(ALL_READS.filter((p) => p !== DISTANCE_READ));
      givenRecords({ ExerciseSession: [session(at(11, 29, 8), at(11, 29, 8, 31))] });

      const week = weekOf(await source().getWeek({ age: 37 }));

      expect(week.workouts[0].distanceMeters).toBeNull();
      expect(mocked.aggregateRecord).not.toHaveBeenCalled();
    });

    test('no distance origin is null', async () => {
      givenRecords({ ExerciseSession: [session(at(11, 29, 8), at(11, 29, 8, 31))] });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.workouts[0].distanceMeters).toBeNull();
    });

    test('heart values come from samples inside the session', async () => {
      givenRecords({
        ExerciseSession: [session(at(12, 3, 7), at(12, 3, 7, 45), 8)],
        HeartRate: [run(12, 3, 7, 0, 11, 130)],
      });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.workouts[0]).toMatchObject({ kind: 'ride', avgBpm: 130, zone2Minutes: 0 });
    });

    test('without the heart-rate grant heart values are null', async () => {
      mocked.getGrantedPermissions.mockResolvedValue(ALL_READS.filter((p) => p !== HEART_RATE_READ));
      givenRecords({
        ExerciseSession: [session(at(12, 3, 7), at(12, 3, 7, 45), 8)],
        HeartRate: [run(12, 3, 7, 0, 11, 120)],
      });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.workouts[0]).toMatchObject({ avgBpm: null, zone2Minutes: null });
      expect(callsOf('HeartRate')).toHaveLength(0);
    });

    test('a session that started before day 1 is left out', async () => {
      givenRecords({ ExerciseSession: [session(at(11, 26, 23, 30), at(11, 27, 0, 30))] });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.workouts).toEqual([]);
    });
  });

  test('AC 8 the latest VO2 max, read from 30 local days before today', async () => {
    givenRecords({ Vo2Max: [vo2(at(11, 20, 8), 40), vo2(at(12, 1, 8), 42.36)] });

    const week = weekOf(await source().getWeek({ age: 37 }));

    expect(week.vo2Max).toEqual({ value: 42.4, date: '2026-12-01' });
    expect(callsOf('Vo2Max')).toStrictEqual([
      ['Vo2Max', { timeRangeFilter: between(new Date(2026, 10, 3), new Date(2026, 11, 4)) }],
    ]);
  });

  test('AC 9 sleep is the night ending today, read from the evening before day 1', async () => {
    givenRecords({ SleepSession: [night(at(12, 2, 22, 48), at(12, 3, 6))] });

    const week = weekOf(await source().getWeek({ age: 37 }));

    expect(week.sleep).toEqual({ start: at(12, 2, 22, 48), end: at(12, 3, 6), minutes: 432, stages: [] });
    expect(week.sleepNights).toBe(1);
    expect(callsOf('SleepSession')).toStrictEqual([
      ['SleepSession', { timeRangeFilter: between(new Date(2026, 10, 26), new Date(2026, 11, 4)) }],
    ]);
  });

  describe('AC 9 grants and empty', () => {
    test('only steps granted reads nothing else', async () => {
      mocked.getGrantedPermissions.mockResolvedValue([STEPS_READ]);
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 6482)]);
      givenRecords({ HeartRate: [run(12, 3, 9, 0, 5, 120)], ExerciseSession: [session(at(12, 3, 7), at(12, 3, 8))] });

      const result = await source().getWeek({ age: 37 });

      expect(mocked.readRecords).not.toHaveBeenCalled();
      expect(result.status).toBe('ok');
      const week = weekOf(result);
      expect(week.days[6]).toEqual({ date: '2026-12-03', steps: 6482, zone2Minutes: null, heart: null });
      expect(week.workouts).toEqual([]);
      expect(week.sleep).toBeNull();
      expect(week.vo2Max).toBeNull();
    });

    test('nothing granted is permissionDenied with no read', async () => {
      mocked.getGrantedPermissions.mockResolvedValue([{ accessType: 'write', recordType: 'Steps' }]);
      await expect(source().getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
      expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
      expect(mocked.readRecords).not.toHaveBeenCalled();
    });

    test.each([
      ['all', ALL_READS],
      ['only steps', [STEPS_READ]],
    ])('%s granted and no data is empty with a full null week', async (_name, granted) => {
      mocked.getGrantedPermissions.mockResolvedValue(granted);

      await expect(source().getWeek({ age: null })).resolves.toEqual({
        status: 'empty',
        data: {
          today: '2026-12-03',
          readAt: now().toISOString(),
          days: dates.map((date) => ({ date, steps: null, zone2Minutes: null, heart: null })),
          sleep: null,
          sleepNights: 0,
          workouts: [],
          vo2Max: null,
          zone2Band: zone2Band(40),
        },
      });
    });
  });

  test('AC 10 a rejected read rejects once with the fixed message and no retry', async () => {
    mocked.readRecords.mockImplementation(async (type) => {
      if (type === 'HeartRate') throw new Error('bpm 152 at 2026-12-03T07:00');
      return { records: [], pageToken: null };
    });

    const error = await source()
      .getWeek({ age: 37 })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(HealthSourceError);
    expect((error as Error).message).toBe(READ_FAILED);
    for (const type of ['HeartRate', 'SleepSession', 'ExerciseSession', 'Vo2Max']) expect(callsOf(type)).toHaveLength(1);
    expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
  });

  test('AC 10 a rejected distance aggregate rejects with the fixed message', async () => {
    givenRecords({ ExerciseSession: [session(at(12, 3, 7), at(12, 3, 8))] });
    mocked.aggregateRecord.mockRejectedValue(new Error('5200 m'));
    await expect(source().getWeek({ age: 37 })).rejects.toThrow(new Error(READ_FAILED));
    expect(mocked.aggregateRecord).toHaveBeenCalledTimes(1);
  });

  test.each(['initialize', 'getGrantedPermissions'] as const)('AC 10 a rejected %s keeps native text out', async (call) => {
    mocked[call].mockRejectedValue(new Error('android.os.RemoteException'));
    await expect(source().getWeek({ age: 37 })).rejects.toThrow(new Error(READ_FAILED));
    await expect(source().getHistoryCount('steps')).rejects.toThrow(new Error(READ_FAILED));
  });

  test('heart rate reads every page and never sends a falsy token', async () => {
    mocked.getGrantedPermissions.mockResolvedValue([HEART_RATE_READ]);
    mocked.readRecords
      .mockResolvedValueOnce({ records: [heartRate([at(12, 3, 9), 61])], pageToken: 'next' })
      .mockResolvedValueOnce({ records: [heartRate([at(12, 3, 10), 62])], pageToken: null });

    const week = weekOf(await source().getWeek({ age: 37 }));

    expect(week.days[6].heart).toEqual({ lowBpm: 61, highBpm: 62, restingBpm: null });
    const window = { timeRangeFilter: between(new Date(2026, 10, 26), new Date(2026, 11, 4)) };
    expect(mocked.readRecords.mock.calls).toStrictEqual([
      ['HeartRate', window],
      ['HeartRate', { ...window, pageToken: 'next' }],
    ]);
  });

  test.each([undefined, ''])('a "%s" token ends the paging', async (pageToken) => {
    mocked.getGrantedPermissions.mockResolvedValue([HEART_RATE_READ]);
    mocked.readRecords.mockResolvedValue({ records: [], pageToken });
    await source().getWeek({ age: 37 });
    expect(mocked.readRecords).toHaveBeenCalledTimes(1);
  });

  describe('AC 12 history counts', () => {
    const historyWindow = between(new Date(2026, 10, 4), new Date(2026, 11, 4));

    test.each([
      ['steps', 'Steps'],
      ['heartRate', 'HeartRate'],
    ] as const)('%s counts days with origins from one aggregate', async (type, recordType) => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-20', 10), b('2026-11-21', 0, []), b('2026-12-03', 5)]);

      await expect(source().getHistoryCount(type)).resolves.toEqual({ status: 'ok', data: 2 });
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledWith({
        recordType,
        timeRangeFilter: historyWindow,
        timeRangeSlicer: { period: 'DAYS', length: 1 },
      });
      expect(mocked.readRecords).not.toHaveBeenCalled();
    });

    test('workouts skip a session that started before the window', async () => {
      givenRecords({ ExerciseSession: [session(at(11, 3, 23), at(11, 4, 1)), session(at(11, 20, 8), at(11, 20, 9))] });
      await expect(source().getHistoryCount('workouts')).resolves.toEqual({ status: 'ok', data: 1 });
    });

    test('workouts count deduped sessions', async () => {
      givenRecords({
        ExerciseSession: [
          session(at(11, 20, 8), at(11, 20, 9)),
          session(at(11, 20, 8, 1), at(11, 20, 8, 59)),
          session(at(12, 1, 18), at(12, 1, 19)),
        ],
      });
      await expect(source().getHistoryCount('workouts')).resolves.toEqual({ status: 'ok', data: 2 });
      expect(callsOf('ExerciseSession')).toStrictEqual([['ExerciseSession', { timeRangeFilter: historyWindow }]]);
    });

    test('sleep counts distinct local wake dates', async () => {
      givenRecords({
        SleepSession: [night(at(12, 2, 23), at(12, 3, 6)), night(at(12, 3, 13), at(12, 3, 14))],
      });
      await expect(source().getHistoryCount('sleep')).resolves.toEqual({ status: 'ok', data: 1 });
    });

    test('a bucket before the window is not counted', async () => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-03', 10), b('2026-11-04', 10)]);
      await expect(source().getHistoryCount('steps')).resolves.toEqual({ status: 'ok', data: 1 });
    });

    test('sleep reads from the evening before day 1 and counts only wake dates in the window', async () => {
      givenRecords({ SleepSession: [night(at(11, 2, 23), at(11, 3, 6)), night(at(11, 3, 23), at(11, 4, 6))] });
      await expect(source().getHistoryCount('sleep')).resolves.toEqual({ status: 'ok', data: 1 });
      expect(callsOf('SleepSession')).toStrictEqual([
        ['SleepSession', { timeRangeFilter: between(new Date(2026, 10, 3), new Date(2026, 11, 4)) }],
      ]);
    });

    test('vo2Max is 1 with any reading, empty with none', async () => {
      givenRecords({ Vo2Max: [vo2(at(11, 20, 8), 40), vo2(at(12, 1, 8), 41)] });
      await expect(source().getHistoryCount('vo2Max')).resolves.toEqual({ status: 'ok', data: 1 });
      givenRecords({});
      await expect(source().getHistoryCount('vo2Max')).resolves.toEqual({ status: 'empty' });
    });

    test('zero is empty', async () => {
      await expect(source().getHistoryCount('steps')).resolves.toEqual({ status: 'empty' });
    });

    test('a type not granted is permissionDenied with no read', async () => {
      mocked.getGrantedPermissions.mockResolvedValue(ALL_READS.filter((p) => p !== EXERCISE_READ));
      await expect(source().getHistoryCount('workouts')).resolves.toEqual({ status: 'permissionDenied' });
      expect(mocked.readRecords).not.toHaveBeenCalled();
    });

    test('one type rejecting leaves a parallel call resolving', async () => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 5)]);
      mocked.readRecords.mockRejectedValue(new Error('sleep 7:12'));
      const s = source();

      const [sleep, steps] = await Promise.allSettled([s.getHistoryCount('sleep'), s.getHistoryCount('steps')]);

      expect(sleep).toEqual({ status: 'rejected', reason: new Error(READ_FAILED) });
      expect(steps).toEqual({ status: 'fulfilled', value: { status: 'ok', data: 1 } });
      expect(mocked.readRecords).toHaveBeenCalledTimes(1);
    });
  });

  describe('u7 type choice', () => {
    test('AC 1 requestAccess asks only for the given reads, deduped, contract order', async () => {
      await source().requestAccess(['workouts', 'distance', 'restingHeartRate', 'workouts']);
      expect(mocked.requestPermission).toHaveBeenCalledWith([RESTING_READ, EXERCISE_READ, DISTANCE_READ]);
    });

    test('AC 1 no argument asks for all seven; [] asks nothing and resolves getAccess', async () => {
      await source().requestAccess();
      expect(mocked.requestPermission).toHaveBeenLastCalledWith(ALL_READS);
      mocked.requestPermission.mockClear();
      await expect(source().requestAccess([])).resolves.toEqual({
        status: 'granted',
        types: HEALTH_DATA_TYPES,
        pastData: 'offered',
      });
      expect(mocked.requestPermission).not.toHaveBeenCalled();
    });

    test('AC 7 returned access comes from getGrantedPermissions', async () => {
      mocked.requestPermission.mockResolvedValue([STEPS_READ]);
      mocked.getGrantedPermissions.mockResolvedValue([STEPS_READ, SLEEP_READ]);
      await expect(source().requestAccess(['steps'])).resolves.toEqual({
        status: 'granted',
        types: ['steps', 'sleep'],
        pastData: 'offered',
      });
    });

    test('AC 7 refused reconnect before restart stays stopped', async () => {
      const store = memoryConnectionStore({ stopped: true });
      mocked.requestPermission.mockResolvedValue([]);
      mocked.getGrantedPermissions.mockResolvedValue([STEPS_READ]);
      expect(await source(store).requestAccess()).toEqual({ status: 'denied', stopped: true });
      expect((await store.read()).stopped).toBe(true);
    });

    test('AC 7 a sheet granting only reads that were not asked keeps stopped', async () => {
      const store = memoryConnectionStore({ stopped: true });
      mocked.requestPermission.mockResolvedValue([SLEEP_READ]);
      expect(await source(store).requestAccess(['steps'])).toEqual({ status: 'denied', stopped: true });
      expect((await store.read()).stopped).toBe(true);
    });

    test('AC 7 a granting sheet clears stopped', async () => {
      const store = memoryConnectionStore({ stopped: true });
      mocked.requestPermission.mockResolvedValue([STEPS_READ]);
      mocked.getGrantedPermissions.mockResolvedValue([STEPS_READ, VO2_READ]);
      expect(await source(store).requestAccess(['steps'])).toEqual({
        status: 'granted',
        types: ['steps', 'vo2Max'],
        pastData: 'offered',
      });
      expect(await store.read()).toEqual({ stopped: false, pastDataAsked: false });
    });
  });

  describe('u7 past data', () => {
    test('AC 4 requestPastData initializes, asks ReadHealthDataHistory once and saves', async () => {
      const store = memoryConnectionStore();
      const s = source(store);
      expect(await s.requestPastData()).toEqual({ status: 'granted', types: HEALTH_DATA_TYPES, pastData: 'requested' });
      expect(mocked.initialize.mock.invocationCallOrder[0]).toBeLessThan(mocked.requestPermission.mock.invocationCallOrder[0]);
      expect(mocked.requestPermission).toHaveBeenCalledTimes(1);
      expect(mocked.requestPermission).toHaveBeenCalledWith([{ accessType: 'read', recordType: 'ReadHealthDataHistory' }]);
      expect(await store.read()).toEqual({ stopped: false, pastDataAsked: true });
      expect(await s.getAccess()).toMatchObject({ pastData: 'requested' });
    });

    test.each([
      [1, 'notInstalled'],
      [2, 'updateRequired'],
    ] as const)('AC 4 status %i requestPastData rejects HealthSourceError %s', async (status, reason) => {
      mocked.getSdkStatus.mockResolvedValue(status);
      const store = memoryConnectionStore();
      const error = await source(store)
        .requestPastData()
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HealthSourceError);
      expect(error).toMatchObject({ reason });
      expect(mocked.requestPermission).not.toHaveBeenCalled();
      expect((await store.read()).pastDataAsked).toBe(false);
    });

    test.each(['requestPermission', 'initialize'] as const)(
      'AC 4 a failed %s rejects READ_FAILED and saves nothing',
      async (call) => {
        mocked[call].mockRejectedValue(new Error('android.os.RemoteException'));
        const store = memoryConnectionStore();
        await expect(source(store).requestPastData()).rejects.toThrow(new Error(READ_FAILED));
        expect((await store.read()).pastDataAsked).toBe(false);
      },
    );
  });

  describe('u7 disconnect', () => {
    test('AC 5 disconnect on a fresh source: save, initialize, then revoke', async () => {
      const store = memoryConnectionStore({ pastDataAsked: true });
      const write = jest.spyOn(store, 'write');
      await source(store).disconnect();
      expect(await store.read()).toEqual({ stopped: true, pastDataAsked: false });
      expect(write.mock.invocationCallOrder[0]).toBeLessThan(mocked.initialize.mock.invocationCallOrder[0]);
      expect(mocked.initialize.mock.invocationCallOrder[0]).toBeLessThan(
        mocked.revokeAllPermissions.mock.invocationCallOrder[0],
      );
      expect(mocked.revokeAllPermissions).toHaveBeenCalledTimes(1);
    });

    test('AC 5 a failed flag save rejects DISCONNECT_FAILED without revoke', async () => {
      const store: ConnectionStore = { read: jest.fn(), write: jest.fn().mockRejectedValue(new Error('keystore')) };
      await expect(source(store).disconnect()).rejects.toThrow(new Error(DISCONNECT_FAILED));
      expect(mocked.revokeAllPermissions).not.toHaveBeenCalled();
      expect(mocked.initialize).not.toHaveBeenCalled();
    });

    test.each([
      ['rejects', () => mocked.revokeAllPermissions.mockRejectedValue(new Error('remote'))],
      ['reports not revoked', () => mocked.revokeAllPermissions.mockResolvedValue({ revoked: false } as never)],
      ['initialize fails', () => mocked.initialize.mockResolvedValue(false)],
    ])('AC 5 revoke that %s rejects DISCONNECT_FAILED and stays stopped', async (_name, arrange) => {
      arrange();
      const store = memoryConnectionStore();
      const s = source(store);
      await expect(s.disconnect()).rejects.toThrow(new Error(DISCONNECT_FAILED));
      expect((await store.read()).stopped).toBe(true);
      mocked.initialize.mockResolvedValue(true);
      await expect(s.getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
      expect(mocked.readRecords).not.toHaveBeenCalled();
    });

    test.each([
      ['void (older Health Connect)', undefined],
      ['boolean true (native 4.1.3)', true],
    ])('AC 5 a %s revoke result resolves', async (_name, result) => {
      mocked.revokeAllPermissions.mockResolvedValue(result as never);
      await expect(source().disconnect()).resolves.toBeUndefined();
    });

    test('AC 5 not installed: flag saved, no initialize, no revoke', async () => {
      mocked.getSdkStatus.mockResolvedValue(1);
      const store = memoryConnectionStore();
      await expect(source(store).disconnect()).resolves.toBeUndefined();
      expect(await store.read()).toEqual({ stopped: true, pastDataAsked: false });
      expect(mocked.initialize).not.toHaveBeenCalled();
      expect(mocked.revokeAllPermissions).not.toHaveBeenCalled();
    });

    test('AC 6 stopped: denied+stopped, no reads; notInstalled still wins', async () => {
      const store = memoryConnectionStore({ stopped: true });
      const s = source(store);
      await expect(s.getAccess()).resolves.toEqual({ status: 'denied', stopped: true });
      await expect(s.getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
      await expect(s.getHistoryCount('steps')).resolves.toEqual({ status: 'permissionDenied' });
      await expect(s.getHistoryCount('steps', { since: '2026-02-10' })).resolves.toEqual({ status: 'permissionDenied' });
      expect(mocked.getGrantedPermissions).not.toHaveBeenCalled();
      expect(mocked.readRecords).not.toHaveBeenCalled();
      expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
      expect(mocked.aggregateRecord).not.toHaveBeenCalled();

      mocked.getSdkStatus.mockResolvedValue(1);
      await expect(s.getAccess()).resolves.toEqual({ status: 'notInstalled' });
      await expect(s.getWeek({ age: 37 })).rejects.toBeInstanceOf(HealthSourceError);
    });

    test('AC 6 a failing flag read rejects READ_FAILED in getWeek; a failing write in requestAccess too', async () => {
      const broken: ConnectionStore = {
        read: () => Promise.reject(new Error('keystore')),
        write: () => Promise.reject(new Error('keystore')),
      };
      await expect(source(broken).getWeek({ age: 37 })).rejects.toThrow(new Error(READ_FAILED));
      await expect(source(broken).getHistoryCount('steps')).rejects.toThrow(new Error(READ_FAILED));
      await expect(source(broken).getAccess()).rejects.toThrow(new Error(READ_FAILED));
      await expect(source(broken).requestPastData()).rejects.toThrow(new Error(READ_FAILED));

      const failingWrite: ConnectionStore = {
        read: async () => ({ stopped: true, pastDataAsked: false }),
        write: () => Promise.reject(new Error('keystore')),
      };
      await expect(source(failingWrite).requestAccess()).rejects.toThrow(new Error(READ_FAILED));
      await expect(source(failingWrite).requestPastData()).rejects.toThrow(new Error(READ_FAILED));
      expect(mocked.readRecords).not.toHaveBeenCalled();
    });
  });

  describe('u7 resting and sleep nights', () => {
    test('AC 8 resting from RestingHeartRate records, latest per day', async () => {
      givenRecords({
        HeartRate: [run(12, 3, 7, 0, 5, 70), run(12, 2, 7, 0, 5, 70)],
        RestingHeartRate: [resting(at(12, 3, 6), 58), resting(at(12, 3, 9), 55.6), resting(at(12, 2, 23, 30), 61)],
      });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.days.map((d) => d.heart?.restingBpm ?? null)).toEqual([null, null, null, null, null, 61, 56]);
      expect(callsOf('RestingHeartRate')).toStrictEqual([
        ['RestingHeartRate', { timeRangeFilter: between(new Date(2026, 10, 27), new Date(2026, 11, 4)) }],
      ]);
    });

    test('AC 8 restingHeartRate not granted: no RestingHeartRate read', async () => {
      mocked.getGrantedPermissions.mockResolvedValue(ALL_READS.filter((p) => p !== RESTING_READ));
      givenRecords({ HeartRate: [run(12, 3, 7, 0, 5, 70)], RestingHeartRate: [resting(at(12, 3, 6), 58)] });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.days[6].heart?.restingBpm).toBeNull();
      expect(callsOf('RestingHeartRate')).toHaveLength(0);
    });

    test('AC 9 sleepNights counts wake dates over 7 days', async () => {
      givenRecords({
        SleepSession: [
          night(at(11, 25, 23), at(11, 26, 6)), // before day 1
          night(at(11, 26, 23), at(11, 27, 6)),
          night(at(11, 29, 23), at(11, 30, 6)),
          night(at(11, 30, 13), at(11, 30, 14)),
          night(at(12, 2, 23), at(12, 3, 6)),
        ],
      });
      const week = weekOf(await source().getWeek({ age: 37 }));
      expect(week.sleepNights).toBe(3);
      expect(week.sleep?.end).toBe(at(12, 3, 6));
    });

    test('AC 9 AC 10 only an old night: sleep null, sleepNights 1, ok, lastData kept', async () => {
      givenRecords({ SleepSession: [night(at(11, 29, 23), at(11, 30, 6))] });
      const s = source();
      const result = await s.getWeek({ age: 37 });
      expect(result.status).toBe('ok');
      expect(weekOf(result).sleep).toBeNull();
      expect(weekOf(result).sleepNights).toBe(1);
      expect(s.getLastDataDate()).toBe('2026-11-30');
    });

    test('AC 10 lastData is the later of the week data and the latest wake date', async () => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-28', 100)]);
      givenRecords({ SleepSession: [night(at(11, 29, 23), at(11, 30, 6))] });
      const s = source();
      await s.getWeek({ age: 37 });
      expect(s.getLastDataDate()).toBe('2026-11-30');
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-02', 100)]);
      await s.getWeek({ age: 37 });
      expect(s.getLastDataDate()).toBe('2026-12-02');
    });
  });

  describe('u7 counts from a date', () => {
    test('AC 11 since 2026-02-10 counts steps over that window', async () => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-02-09', 1), b('2026-02-10', 5), b('2026-07-01', 5)]);
      await expect(source().getHistoryCount('steps', { since: '2026-02-10' })).resolves.toEqual({ status: 'ok', data: 2 });
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledWith({
        recordType: 'Steps',
        timeRangeFilter: between(new Date(2026, 1, 10), new Date(2026, 11, 4)),
        timeRangeSlicer: { period: 'DAYS', length: 1 },
      });
    });

    test.each([
      ['workouts', 'ExerciseSession', new Date(2026, 1, 10)],
      ['vo2Max', 'Vo2Max', new Date(2026, 1, 10)],
      ['restingHeartRate', 'RestingHeartRate', new Date(2026, 1, 10)],
      ['sleep', 'SleepSession', new Date(2026, 1, 9)],
    ] as const)('AC 11 since reads %s from its local midnight', async (type, recordType, start) => {
      await source().getHistoryCount(type, { since: '2026-02-10' });
      expect(callsOf(recordType)).toStrictEqual([[recordType, { timeRangeFilter: between(start, new Date(2026, 11, 4)) }]]);
    });

    test('AC 11 since on a skipped midnight, clock 23:30', async () => {
      // 2018-11-04 00:00 does not exist in Sao Paulo.
      expect(new Date(2018, 10, 4).getHours()).toBe(1);
      const days = ['2018-11-03', '2018-11-04', '2018-11-05', '2018-11-06', '2018-11-07', '2018-11-08', '2018-11-09', '2018-11-10'];
      mocked.aggregateGroupByPeriod.mockResolvedValue(days.map((day) => b(day, 10)));
      const s = new HealthConnectSource({ now: () => new Date(2018, 10, 10, 23, 30), store: memoryConnectionStore() });
      await expect(s.getHistoryCount('steps', { since: '2018-11-04' })).resolves.toEqual({ status: 'ok', data: 7 });
      expect(mocked.aggregateGroupByPeriod.mock.calls[0][0].timeRangeFilter).toEqual(
        between(new Date(2018, 10, 3), new Date(2018, 10, 11)),
      );
    });

    test('AC 11 since today counts one day; since after today: empty, no library read', async () => {
      mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-02', 10), b('2026-12-03', 10)]);
      await expect(source().getHistoryCount('steps', { since: '2026-12-03' })).resolves.toEqual({ status: 'ok', data: 1 });
      jest.clearAllMocks();
      await expect(source().getHistoryCount('steps', { since: '2026-12-04' })).resolves.toEqual({ status: 'empty' });
      expect(mocked.getGrantedPermissions).not.toHaveBeenCalled();
      expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
      expect(mocked.readRecords).not.toHaveBeenCalled();
    });

    test('AC 11 a malformed since rejects READ_FAILED', async () => {
      await expect(source().getHistoryCount('steps', { since: '2026-2-10' })).rejects.toThrow(new Error(READ_FAILED));
    });

    test('AC 11 restingHeartRate count = distinct local dates', async () => {
      givenRecords({
        RestingHeartRate: [
          resting(at(11, 20, 6), 58),
          resting(at(11, 20, 23, 30), 57),
          resting(at(12, 1, 6), 56),
          resting(at(11, 3, 23), 60), // before the window
        ],
      });
      await expect(source().getHistoryCount('restingHeartRate')).resolves.toEqual({ status: 'ok', data: 2 });
      expect(callsOf('RestingHeartRate')).toStrictEqual([
        ['RestingHeartRate', { timeRangeFilter: between(new Date(2026, 10, 4), new Date(2026, 11, 4)) }],
      ]);
    });

    test('AC 11 restingHeartRate not granted is permissionDenied', async () => {
      mocked.getGrantedPermissions.mockResolvedValue([STEPS_READ]);
      await expect(source().getHistoryCount('restingHeartRate')).resolves.toEqual({ status: 'permissionDenied' });
    });

    test('AC 12 old since whose read rejects retries over 30 days', async () => {
      mocked.aggregateGroupByPeriod.mockRejectedValueOnce(new Error('history')).mockResolvedValueOnce([b('2026-12-03', 5)]);
      await expect(source().getHistoryCount('steps', { since: '2026-02-10' })).resolves.toEqual({ status: 'ok', data: 1 });
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(2);
      expect(mocked.aggregateGroupByPeriod.mock.calls[1][0].timeRangeFilter).toEqual(
        between(new Date(2026, 10, 4), new Date(2026, 11, 4)),
      );
    });

    test('AC 12 both reads rejecting rejects READ_FAILED', async () => {
      mocked.aggregateGroupByPeriod.mockRejectedValue(new Error('history'));
      await expect(source().getHistoryCount('steps', { since: '2026-02-10' })).rejects.toThrow(new Error(READ_FAILED));
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(2);
    });

    test('AC 12 since 29 days back does not retry', async () => {
      mocked.aggregateGroupByPeriod.mockRejectedValue(new Error('x'));
      await expect(source().getHistoryCount('steps', { since: '2026-11-04' })).rejects.toThrow(new Error(READ_FAILED));
      expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
    });
  });

  test('AC 6 f1 u2 openSettings opens Health Connect settings when available', async () => {
    await expect(source().openSettings()).resolves.toBeUndefined();
    expect(mocked.openHealthConnectSettings).toHaveBeenCalledTimes(1);
    expect(mocked.initialize).not.toHaveBeenCalled();
  });

  test.each([
    [1, 'notInstalled'],
    [2, 'updateRequired'],
    [0, 'notInstalled'],
    [null, 'notInstalled'], // null: the status call rejects
  ] as const)('f1 u2 openSettings with status %s rejects %s and opens nothing', async (status, reason) => {
    if (status === null) mocked.getSdkStatus.mockRejectedValue(new Error('x'));
    else mocked.getSdkStatus.mockResolvedValue(status);

    const error = await source()
      .openSettings()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HealthSourceError);
    expect(error).toMatchObject({ reason });
    expect(mocked.openHealthConnectSettings).not.toHaveBeenCalled();
    expect(mocked.initialize).not.toHaveBeenCalled();
  });
});

describe('AC 15 getLastDataDate', () => {
  const source = () =>
    new HealthConnectSource({ now: () => new Date(2026, 11, 3, 18, 30), store: memoryConnectionStore() });

  beforeEach(() => {
    jest.resetAllMocks();
    mocked.getSdkStatus.mockResolvedValue(3);
    mocked.initialize.mockResolvedValue(true);
    mocked.getGrantedPermissions.mockResolvedValue(ALL_READS);
    mocked.aggregateGroupByPeriod.mockResolvedValue([]);
    givenRecords({});
  });

  test('is null before a read, the date after an ok week, and survives empty and denied reads', async () => {
    const s = source();
    expect(s.getLastDataDate()).toBeNull();
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-01', 4120)]);
    await expect(s.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'ok' });
    expect(s.getLastDataDate()).toBe('2026-12-01');

    mocked.aggregateGroupByPeriod.mockResolvedValue([]);
    await expect(s.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'empty' });
    expect(s.getLastDataDate()).toBe('2026-12-01');

    mocked.getGrantedPermissions.mockResolvedValue([]);
    await expect(s.getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
    expect(s.getLastDataDate()).toBe('2026-12-01');
  });
});

describe('createHealthRepository', () => {
  // Explicit .ts: jest-expo would resolve the .ios file (spec Design 3).
  const { createHealthRepository } =
    jest.requireActual<typeof import('../create-health-repository')>('../create-health-repository.ts');

  test.each([
    ['android', undefined, HealthConnectSource],
    ['android', 'fake', FakeSource],
    ['ios', undefined, FakeSource],
    ['web', '', FakeSource],
  ] as const)('AC 8 %s/%s', (os, src, Cls) => {
    expect(createHealthRepository(os, src)).toBeInstanceOf(Cls);
  });
});
