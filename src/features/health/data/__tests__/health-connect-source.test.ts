import {
  aggregateGroupByPeriod,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  requestPermission,
  type AggregationGroupResult,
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
  openHealthConnectSettings: jest.fn(),
}));

const mocked = {
  getSdkStatus: jest.mocked(getSdkStatus),
  initialize: jest.mocked(initialize),
  getGrantedPermissions: jest.mocked(getGrantedPermissions),
  requestPermission: jest.mocked(requestPermission),
  aggregateGroupByPeriod: jest.mocked(aggregateGroupByPeriod),
  openHealthConnectSettings: jest.mocked(openHealthConnectSettings),
};

const STEPS_READ = { accessType: 'read', recordType: 'Steps' } as const;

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
    mocked.getGrantedPermissions.mockResolvedValue([STEPS_READ]);
    mocked.requestPermission.mockResolvedValue([STEPS_READ]);
    mocked.aggregateGroupByPeriod.mockResolvedValue([]);
  });

  const expectNoReads = () => {
    expect(mocked.initialize).not.toHaveBeenCalled();
    expect(mocked.getGrantedPermissions).not.toHaveBeenCalled();
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
  };

  test.each([
    [1, 'notInstalled'],
    [2, 'updateRequired'],
    [0, 'notInstalled'],
  ] as const)('AC 1 status %i rejects %s before any other call', async (status, reason) => {
    mocked.getSdkStatus.mockResolvedValue(status);
    const source = new HealthConnectSource({ now });
    const expected = new HealthSourceError(reason);

    for (const call of [() => source.getTodaySummary(), () => source.requestPermissions()]) {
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

  test('AC 3 Steps read not granted is permissionDenied with no read', async () => {
    mocked.getGrantedPermissions.mockResolvedValue([{ accessType: 'write', recordType: 'Steps' }]);
    await expect(new HealthConnectSource({ now }).getTodaySummary()).resolves.toEqual({ status: 'permissionDenied' });
    expect(mocked.aggregateGroupByPeriod).not.toHaveBeenCalled();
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

  test('a read that crosses midnight keeps date and steps on the same day', async () => {
    const clock = jest.fn(() => new Date(2026, 11, 4, 0, 0)).mockReturnValueOnce(new Date(2026, 11, 3, 23, 59));
    mocked.aggregateGroupByPeriod.mockResolvedValue([b('2026-12-03', 6482)]);

    const result = await new HealthConnectSource({ now: clock }).getTodaySummary();

    if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
    expect(result.data.date).toBe('2026-12-03');
    expect(result.data.steps).toBe(6482);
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

  test('AC 6 requestPermissions asks for Steps read only', async () => {
    const source = new HealthConnectSource({ now });
    await expect(source.requestPermissions()).resolves.toBe(true);
    expect(mocked.requestPermission).toHaveBeenCalledWith([{ accessType: 'read', recordType: 'Steps' }]);

    mocked.requestPermission.mockResolvedValue([]);
    await expect(source.requestPermissions()).resolves.toBe(false);
  });

  test('AC 6 openSettings opens Health Connect settings', () => {
    new HealthConnectSource({ now }).openSettings();
    expect(mocked.openHealthConnectSettings).toHaveBeenCalledTimes(1);
  });

  test('AC 7 an aggregate rejection rejects getTodaySummary', async () => {
    mocked.aggregateGroupByPeriod.mockRejectedValue(new Error('x'));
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
