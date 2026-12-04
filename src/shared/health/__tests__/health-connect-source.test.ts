import {
  aggregateGroupByPeriod,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  type AggregationGroupResult,
  type HeartRateRecord,
  type SleepSessionRecord,
} from 'react-native-health-connect';

import { createHealthRepository } from '../create-health-repository';
import { FakeSource } from '../fake-source';
import { toStepDays } from '../health-connect-mapper';
import { HealthConnectSource } from '../health-connect-source';
import { HealthSourceError } from '../health-repository';

jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
  getSdkStatus: jest.fn(),
  initialize: jest.fn(),
  getGrantedPermissions: jest.fn(),
  requestPermission: jest.fn(),
  aggregateGroupByPeriod: jest.fn(),
  readRecords: jest.fn(),
  openHealthConnectSettings: jest.fn(),
}));

const mocked = {
  getSdkStatus: jest.mocked(getSdkStatus),
  initialize: jest.mocked(initialize),
  getGrantedPermissions: jest.mocked(getGrantedPermissions),
  requestPermission: jest.mocked(requestPermission),
  aggregateGroupByPeriod: jest.mocked(aggregateGroupByPeriod),
  openHealthConnectSettings: jest.mocked(openHealthConnectSettings),
  // The native side sends pageToken: null on the last page, which the library type omits.
  readRecords: jest.mocked(readRecords) as unknown as jest.Mock<
    Promise<{ records: unknown[]; pageToken?: string | null }>,
    [string, { timeRangeFilter: unknown; pageToken?: string }]
  >,
};

const STEPS_READ = { accessType: 'read', recordType: 'Steps' } as const;
const HEART_RATE_READ = { accessType: 'read', recordType: 'HeartRate' } as const;
const SLEEP_READ = { accessType: 'read', recordType: 'SleepSession' } as const;
const ALL_READS = [STEPS_READ, HEART_RATE_READ, SLEEP_READ];

const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

const between = (start: Date, end: Date) => ({
  operator: 'between',
  startTime: start.toISOString(),
  endTime: end.toISOString(),
});
const HEART_RATE_WINDOW = between(new Date(2026, 11, 2), new Date(2026, 11, 4));
const SLEEP_WINDOW = between(new Date(2026, 11, 1), new Date(2026, 11, 4));

const heartRate = (time: string, beatsPerMinute: number): HeartRateRecord => ({
  recordType: 'HeartRate',
  startTime: time,
  endTime: time,
  samples: [{ time, beatsPerMinute }],
});

const night = (startTime: string, endTime: string): SleepSessionRecord => ({
  recordType: 'SleepSession',
  startTime,
  endTime,
});

function mockRecords(records: { HeartRate?: HeartRateRecord[]; SleepSession?: SleepSessionRecord[] }) {
  mocked.readRecords.mockImplementation(async (type) => ({
    records: records[type as keyof typeof records] ?? [],
    pageToken: null,
  }));
}

const readTypes = () => mocked.readRecords.mock.calls.map(([type]) => type).sort();

const b = (day: string, count: number, origins: string[] = ['com.app']): AggregationGroupResult<'Steps'> => ({
  startTime: `${day}T00:00`,
  endTime: `${day}T23:59`,
  result: { COUNT_TOTAL: count, dataOrigins: origins },
});

const dates = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];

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

  test('HealthSourceError carries reason and safe message', () => {
    const e = new HealthSourceError('notInstalled');
    expect(e).toBeInstanceOf(Error);
    expect(e.reason).toBe('notInstalled');
    expect(e.message).toBe('Health Connect is not installed on this phone. Install it from the Play Store, then try again.');
    expect(new HealthSourceError('updateRequired').message).toBe(
      'Install or update Health Connect from the Play Store, then try again.',
    );
  });
});

describe('HealthConnectSource', () => {
  const now = () => new Date(2026, 11, 3, 15, 0);

  beforeEach(() => {
    jest.resetAllMocks();
    mocked.getSdkStatus.mockResolvedValue(3);
    mocked.initialize.mockResolvedValue(true);
    mocked.getGrantedPermissions.mockResolvedValue(ALL_READS);
    mocked.requestPermission.mockResolvedValue(ALL_READS);
    mocked.aggregateGroupByPeriod.mockResolvedValue([]);
    mockRecords({});
  });

  const expectNoReads = () => {
    expect(mocked.initialize).not.toHaveBeenCalled();
    expect(mocked.getGrantedPermissions).not.toHaveBeenCalled();
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
    expect(mocked.readRecords).not.toHaveBeenCalled();
  };

  test.each([
    [1, 'notInstalled'],
    [2, 'updateRequired'],
    [0, 'notInstalled'],
  ] as const)('AC 1 status %i rejects %s before any other call', async (status, reason) => {
    mocked.getSdkStatus.mockResolvedValue(status);
    const source = new HealthConnectSource({ now });
    const expected = new HealthSourceError(reason);

    for (const call of [
      () => source.getTodaySummary(),
      () => source.getStepsHistory(7),
      () => source.getHeartRate('2026-12-03'),
      () => source.getSleep('2026-12-03'),
      () => source.requestPermissions(),
    ]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HealthSourceError);
      expect(error).toMatchObject({ reason, message: expected.message });
    }
    expectNoReads();
    expect(mocked.requestPermission).not.toHaveBeenCalled();
  });

  test('AC 2 initialize runs once over two calls', async () => {
    const source = new HealthConnectSource({ now });
    await source.getTodaySummary();
    await source.getTodaySummary();
    expect(mocked.initialize).toHaveBeenCalledTimes(1);
  });

  test('AC 2 initialize resolving false rejects, and a later call tries again', async () => {
    mocked.initialize.mockResolvedValueOnce(false);
    const source = new HealthConnectSource({ now });
    await expect(source.getTodaySummary()).rejects.toThrow(Error);
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();

    await expect(source.getTodaySummary()).resolves.toEqual({ status: 'empty' });
    expect(mocked.initialize).toHaveBeenCalledTimes(2);
  });

  test('AC 3 nothing granted is permissionDenied with no read', async () => {
    mocked.getGrantedPermissions.mockResolvedValue([{ accessType: 'write', recordType: 'Steps' }]);
    await expect(new HealthConnectSource({ now }).getTodaySummary()).resolves.toEqual({ status: 'permissionDenied' });
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
    expect(mocked.readRecords).not.toHaveBeenCalled();
  });

  test('AC 4 one aggregate call over seven local days', async () => {
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-27', 7421), b('2026-12-03', 6482)]);

    const result = await new HealthConnectSource({ now }).getTodaySummary();

    expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
    expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledWith({
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: new Date(2026, 10, 27).toISOString(),
        endTime: new Date(2026, 11, 4).toISOString(),
      },
      timeRangeSlicer: { period: 'DAYS', length: 1 },
    });
    const counts = [7421, 0, 0, 0, 0, 0, 6482];
    expect(result).toEqual({
      status: 'ok',
      data: {
        date: '2026-12-03',
        steps: 6482,
        stepsWeek: dates.map((date, i) => ({ date, count: counts[i] })),
        heartRate: [],
        sleep: null,
      },
    });
  });

  test('AC 5 no bucket for today gives steps null and a zero last day', async () => {
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-27', 7421)]);

    const result = await new HealthConnectSource({ now }).getTodaySummary();

    if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
    expect(result.data.steps).toBeNull();
    expect(result.data.stepsWeek[6]).toEqual({ date: '2026-12-03', count: 0 });
  });

  test.each([
    ['no buckets', []],
    ['buckets without origins', [b('2026-11-30', 0, []), b('2026-12-03', 0, [])]],
  ])('AC 5 %s is empty', async (_name, groups) => {
    mocked.aggregateGroupByPeriod.mockResolvedValue(groups);
    await expect(new HealthConnectSource({ now }).getTodaySummary()).resolves.toEqual({ status: 'empty' });
  });

  test('a read that crosses midnight keeps every metric on the same day', async () => {
    const clock = jest.fn(() => new Date(2026, 11, 4, 0, 0)).mockReturnValueOnce(new Date(2026, 11, 3, 23, 59));
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 6482)]);
    mockRecords({ HeartRate: [heartRate(at(12, 3, 23, 58), 60)], SleepSession: [night(at(12, 2, 23), at(12, 3, 7))] });

    const result = await new HealthConnectSource({ now: clock }).getTodaySummary();

    if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
    expect(result.data.date).toBe('2026-12-03');
    expect(result.data.steps).toBe(6482);
    expect(result.data.heartRate).toEqual([{ time: at(12, 3, 23, 58), bpm: 60 }]);
    expect(result.data.sleep).toMatchObject({ end: at(12, 3, 7) });
  });

  test('AC 14 DST week keeps seven consecutive calendar days', async () => {
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-03', 100)]);

    const result = await new HealthConnectSource({ now: () => new Date(2026, 10, 3, 0, 30) }).getTodaySummary();

    expect(mocked.aggregateGroupByPeriod.mock.calls[0][0].timeRangeFilter).toEqual({
      operator: 'between',
      startTime: new Date(2026, 9, 28).toISOString(),
      endTime: new Date(2026, 10, 4).toISOString(),
    });
    if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
    expect(result.data.date).toBe('2026-11-03');
    expect(result.data.stepsWeek.map((d) => d.date)).toEqual([
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
    ]);
  });

  // Discriminates only where a midnight is skipped, e.g. TZ=America/Santiago.
  test('a step window never starts on a skipped midnight', async () => {
    await new HealthConnectSource({ now: () => new Date(2026, 8, 12, 12) }).getStepsHistory(7);

    const { startTime } = mocked.aggregateGroupByPeriod.mock.calls[0][0].timeRangeFilter as { startTime: string };
    expect(new Date(startTime).getHours()).toBe(0);
  });

  test('u5 AC 9 requestPermissions asks for the three read permissions', async () => {
    await expect(new HealthConnectSource({ now }).requestPermissions()).resolves.toBe(true);
    expect(mocked.requestPermission).toHaveBeenCalledWith(ALL_READS);
  });

  test.each(ALL_READS)('u5 AC 9 $recordType alone granted is true', async (permission) => {
    mocked.requestPermission.mockResolvedValue([permission]);
    await expect(new HealthConnectSource({ now }).requestPermissions()).resolves.toBe(true);
  });

  test('u5 AC 9 none granted is false', async () => {
    mocked.requestPermission.mockResolvedValue([{ accessType: 'write', recordType: 'HeartRate' }]);
    await expect(new HealthConnectSource({ now }).requestPermissions()).resolves.toBe(false);
  });

  test('AC 6 f1 u2 openSettings opens Health Connect settings when available', async () => {
    await expect(new HealthConnectSource({ now }).openSettings()).resolves.toBeUndefined();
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

    const error = await new HealthConnectSource({ now }).openSettings().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HealthSourceError);
    expect(error).toMatchObject({ reason });
    expect(mocked.openHealthConnectSettings).not.toHaveBeenCalled();
    expect(mocked.initialize).not.toHaveBeenCalled();
  });

  test('AC 7 an aggregate rejection rejects getTodaySummary', async () => {
    mocked.aggregateGroupByPeriod.mockRejectedValue(new Error('x'));
    await expect(new HealthConnectSource({ now }).getTodaySummary()).rejects.toThrow('x');
  });

  test('u5 AC 5 heart rate reads every page and never sends a falsy token', async () => {
    mocked.readRecords
      .mockResolvedValueOnce({ records: [heartRate(at(12, 3, 9), 61)], pageToken: 'next' })
      .mockResolvedValueOnce({ records: [heartRate(at(12, 3, 10), 62)], pageToken: null });

    await expect(new HealthConnectSource({ now }).getHeartRate('2026-12-03')).resolves.toEqual({
      status: 'ok',
      data: [
        { time: at(12, 3, 9), bpm: 61 },
        { time: at(12, 3, 10), bpm: 62 },
      ],
    });

    expect(mocked.readRecords).toHaveBeenCalledTimes(2);
    const [first, second] = mocked.readRecords.mock.calls;
    expect(first).toStrictEqual(['HeartRate', { timeRangeFilter: HEART_RATE_WINDOW }]);
    expect(second).toStrictEqual(['HeartRate', { timeRangeFilter: HEART_RATE_WINDOW, pageToken: 'next' }]);
  });

  test.each([undefined, ''])('u5 AC 5 a "%s" token ends the paging', async (pageToken) => {
    mocked.readRecords.mockResolvedValue({ records: [], pageToken });
    await new HealthConnectSource({ now }).getHeartRate('2026-12-03');
    expect(mocked.readRecords).toHaveBeenCalledTimes(1);
  });

  test('u5 AC 5 sleep reads from two days before to the end of the date', async () => {
    mockRecords({ SleepSession: [night(at(12, 2, 23), at(12, 3, 7))] });

    await expect(new HealthConnectSource({ now }).getSleep('2026-12-03')).resolves.toEqual({
      status: 'ok',
      data: { start: at(12, 2, 23), end: at(12, 3, 7), stages: [] },
    });
    expect(mocked.readRecords.mock.calls).toStrictEqual([['SleepSession', { timeRangeFilter: SLEEP_WINDOW }]]);
  });

  const methods = [
    ['getStepsHistory', STEPS_READ, (s: HealthConnectSource) => s.getStepsHistory(7)],
    ['getHeartRate', HEART_RATE_READ, (s: HealthConnectSource) => s.getHeartRate('2026-12-03')],
    ['getSleep', SLEEP_READ, (s: HealthConnectSource) => s.getSleep('2026-12-03')],
  ] as const;

  test.each(methods)('u5 AC 6 %s without its permission is denied with no read', async (_name, own, call) => {
    mocked.getGrantedPermissions.mockResolvedValue(ALL_READS.filter((p) => p !== own));
    await expect(call(new HealthConnectSource({ now }))).resolves.toEqual({ status: 'permissionDenied' });
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
    expect(mocked.readRecords).not.toHaveBeenCalled();
  });

  test.each(methods)('u5 AC 6 %s with its permission and no data is empty', async (_name, own, call) => {
    mocked.getGrantedPermissions.mockResolvedValue([own]);
    await expect(call(new HealthConnectSource({ now }))).resolves.toEqual({ status: 'empty' });
  });

  test.each(methods)('u5 AC 6 %s rejects when the library rejects', async (_name, _own, call) => {
    mocked.aggregateGroupByPeriod.mockRejectedValue(new Error('x'));
    mocked.readRecords.mockRejectedValue(new Error('x'));
    await expect(call(new HealthConnectSource({ now }))).rejects.toThrow('x');
  });

  test.each([0, -1, 1.5, Number.NaN])('u5 AC 6 days %d rejects without reading', async (days) => {
    await expect(new HealthConnectSource({ now }).getStepsHistory(days)).rejects.toThrow('whole number of days');
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
  });

  test.each(['2026-12-3', '2026-02-30', 'today'])('u5 AC 6 date "%s" rejects without reading', async (date) => {
    const source = new HealthConnectSource({ now });
    await expect(source.getHeartRate(date)).rejects.toThrow('YYYY-MM-DD');
    await expect(source.getSleep(date)).rejects.toThrow('YYYY-MM-DD');
    expect(mocked.readRecords).not.toHaveBeenCalled();
  });

  test('u5 AC 7 steps history is zero-filled and equals the summary week', async () => {
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-11-27', 7421), b('2026-12-03', 6482)]);
    const source = new HealthConnectSource({ now });

    const history = await source.getStepsHistory(7);

    expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
    const counts = [7421, 0, 0, 0, 0, 0, 6482];
    expect(history).toStrictEqual({ status: 'ok', data: dates.map((date, i) => ({ date, count: counts[i] })) });
    const summary = await source.getTodaySummary();
    if (history.status !== 'ok' || summary.status !== 'ok') throw new Error('expected ok');
    expect(summary.data.stepsWeek).toStrictEqual(history.data);
  });

  test('u5 AC 8 the summary carries today heart rate and the night', async () => {
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 6482)]);
    mockRecords({
      HeartRate: [heartRate(at(12, 2, 23), 55), heartRate(at(12, 3, 9), 61)],
      SleepSession: [night(at(12, 2, 23), at(12, 3, 7))],
    });

    const result = await new HealthConnectSource({ now }).getTodaySummary();

    expect(result).toMatchObject({
      status: 'ok',
      data: {
        steps: 6482,
        heartRate: [{ time: at(12, 3, 9), bpm: 61 }],
        sleep: { start: at(12, 2, 23), end: at(12, 3, 7), stages: [] },
      },
    });
  });

  test('u5 AC 8 the summary sleep falls back to yesterday exactly as getSleep does', async () => {
    mockRecords({ SleepSession: [night(at(12, 1, 23), at(12, 2, 7))] });
    const source = new HealthConnectSource({ now });

    const summary = await source.getTodaySummary();
    const sleep = await source.getSleep('2026-12-03');

    if (summary.status !== 'ok' || sleep.status !== 'ok') throw new Error('expected ok');
    expect(sleep.data.end).toBe(at(12, 2, 7));
    expect(summary.data.sleep).toEqual(sleep.data);
    const sleepCalls = mocked.readRecords.mock.calls.filter(([type]) => type === 'SleepSession');
    expect(sleepCalls).toHaveLength(2);
    expect(sleepCalls[0]).toStrictEqual(sleepCalls[1]);
    expect(sleepCalls[0][1]).toStrictEqual({ timeRangeFilter: SLEEP_WINDOW });
  });

  test.each([
    ['Steps', STEPS_READ, [], { steps: 6482, heartRate: [], sleep: null }],
    ['HeartRate', HEART_RATE_READ, ['HeartRate'], { steps: null, heartRate: [{ bpm: 61 }], sleep: null }],
    ['SleepSession', SLEEP_READ, ['SleepSession'], { steps: null, heartRate: [], sleep: { stages: [] } }],
  ] as const)('u5 AC 8 only %s granted with data is ok', async (_name, permission, reads, expected) => {
    mocked.getGrantedPermissions.mockResolvedValue([permission]);
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 6482)]);
    mockRecords({ HeartRate: [heartRate(at(12, 3, 9), 61)], SleepSession: [night(at(12, 2, 23), at(12, 3, 7))] });

    const result = await new HealthConnectSource({ now }).getTodaySummary();

    expect(result).toMatchObject({ status: 'ok', data: expected });
    if (result.status !== 'ok') throw new Error('expected ok');
    const counts = permission === STEPS_READ ? [0, 0, 0, 0, 0, 0, 6482] : [0, 0, 0, 0, 0, 0, 0];
    expect(result.data.stepsWeek).toStrictEqual(dates.map((date, i) => ({ date, count: counts[i] })));
    expect(mocked.aggregateGroupByPeriod).toHaveBeenCalledTimes(permission === STEPS_READ ? 1 : 0);
    expect(readTypes()).toEqual(reads);
  });

  test('u5 AC 8 all granted, a metric without data is blank', async () => {
    mockRecords({ HeartRate: [heartRate(at(12, 3, 9), 61)] });

    await expect(new HealthConnectSource({ now }).getTodaySummary()).resolves.toMatchObject({
      status: 'ok',
      data: { steps: null, sleep: null },
    });
  });

  test.each(ALL_READS)('u5 AC 8 no data and $recordType missing is permissionDenied', async (missing) => {
    mocked.getGrantedPermissions.mockResolvedValue(ALL_READS.filter((p) => p !== missing));
    await expect(new HealthConnectSource({ now }).getTodaySummary()).resolves.toEqual({ status: 'permissionDenied' });
  });

  test('u5 AC 8 no data with all granted is empty', async () => {
    await expect(new HealthConnectSource({ now }).getTodaySummary()).resolves.toEqual({ status: 'empty' });
  });

  test.each(['HeartRate', 'SleepSession'])('u5 AC 8 a failing %s read rejects the summary', async (failing) => {
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 6482)]);
    mocked.readRecords.mockImplementation(async (type) => {
      if (type === failing) throw new Error('x');
      return { records: [] };
    });
    await expect(new HealthConnectSource({ now }).getTodaySummary()).rejects.toThrow('x');
  });
});

describe('createHealthRepository', () => {
  test.each([
    ['android', undefined, HealthConnectSource],
    ['android', 'fake', FakeSource],
    ['ios', undefined, FakeSource],
    ['web', '', FakeSource],
  ] as const)('AC 8 %s/%s', (os, src, Cls) => {
    expect(createHealthRepository(os, src)).toBeInstanceOf(Cls);
  });
});
