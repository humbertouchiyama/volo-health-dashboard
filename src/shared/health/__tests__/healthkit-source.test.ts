/** @jest-environment ./jest/time-zone-environment.js */
import * as HealthKit from '@kingstinct/react-native-healthkit';
import { Linking } from 'react-native';

import { HealthSourceError } from '../health-repository';
import { HealthKitSource } from '../healthkit-source';
import { HEALTH_DATA_TYPES, READ_FAILED, type HealthWeek, type HealthWeekResult } from '../types';
import { zone2Band } from '../zone2';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

// The root mock in __mocks__ stands in for the library (spec Design 3).
const lib = {
  isHealthDataAvailable: HealthKit.isHealthDataAvailable as unknown as jest.Mock,
  requestAuthorization: HealthKit.requestAuthorization as unknown as jest.Mock,
  getRequestStatusForAuthorization: HealthKit.getRequestStatusForAuthorization as unknown as jest.Mock,
  queryStatisticsCollectionForQuantity: HealthKit.queryStatisticsCollectionForQuantity as unknown as jest.Mock,
  queryQuantitySamples: HealthKit.queryQuantitySamples as unknown as jest.Mock,
  queryCategorySamples: HealthKit.queryCategorySamples as unknown as jest.Mock,
  queryWorkoutSamples: HealthKit.queryWorkoutSamples as unknown as jest.Mock,
};
const queries = [
  lib.requestAuthorization,
  lib.getRequestStatusForAuthorization,
  lib.queryStatisticsCollectionForQuantity,
  lib.queryQuantitySamples,
  lib.queryCategorySamples,
  lib.queryWorkoutSamples,
];

const READS = [
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierHeartRate',
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierVO2Max',
  'HKWorkoutTypeIdentifier',
];
const NOW = new Date(2026, 11, 3, 18, 30);
const at = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min);
const source = (now = NOW) => new HealthKitSource({ now: () => now });

type QuantityOptions = { unit: string; limit: number; ascending: boolean; filter: { date: { startDate: Date; endDate: Date } } };
const heartCall = () => lib.queryQuantitySamples.mock.calls.find(([id]) => id === 'HKQuantityTypeIdentifierHeartRate');
const vo2Call = () => lib.queryQuantitySamples.mock.calls.find(([id]) => id === 'HKQuantityTypeIdentifierVO2Max');

function samplesBy(byId: Record<string, unknown[]>) {
  lib.queryQuantitySamples.mockImplementation(async (id: string) => byId[id] ?? []);
}

async function week(age: number | null = 37): Promise<HealthWeek> {
  const result = await source().getWeek({ age });
  if (result.status === 'permissionDenied') throw new Error('expected a week');
  return result.data;
}

beforeEach(() => {
  for (const mock of Object.values(lib)) mock.mockReset();
  lib.isHealthDataAvailable.mockReturnValue(true);
  lib.requestAuthorization.mockResolvedValue(true);
  lib.getRequestStatusForAuthorization.mockResolvedValue(HealthKit.AuthorizationRequestStatus.unnecessary);
  lib.queryStatisticsCollectionForQuantity.mockResolvedValue([]);
  lib.queryQuantitySamples.mockResolvedValue([]);
  lib.queryCategorySamples.mockResolvedValue([]);
  lib.queryWorkoutSamples.mockResolvedValue([]);
});

describe('access', () => {
  it('AC 1: asks once for the six reads and nothing to share', async () => {
    await expect(source().requestAccess()).resolves.toEqual({ status: 'granted', types: HEALTH_DATA_TYPES });
    expect(lib.requestAuthorization).toHaveBeenCalledTimes(1);
    const [arg] = lib.requestAuthorization.mock.calls[0];
    expect(Object.keys(arg)).toEqual(['toRead']);
    expect([...arg.toRead].sort()).toEqual([...READS].sort());
  });

  describe.each(['getAccess', 'requestAccess'] as const)('AC 2 %s', (member) => {
    it('is unsupported without a health store, with no other call', async () => {
      lib.isHealthDataAvailable.mockReturnValue(false);
      await expect(source()[member]()).resolves.toEqual({ status: 'unsupported' });
      for (const mock of queries) expect(mock).not.toHaveBeenCalled();
    });

    it.each([1, 0])('status %i is denied', async (status) => {
      lib.getRequestStatusForAuthorization.mockResolvedValue(status);
      await expect(source()[member]()).resolves.toEqual({ status: 'denied' });
    });

    it('status 2 grants every type in contract order', async () => {
      await expect(source()[member]()).resolves.toEqual({ status: 'granted', types: HEALTH_DATA_TYPES });
    });
  });
});

describe('getWeek', () => {
  it('AC 3: unsupported rejects, denied is permissionDenied', async () => {
    lib.isHealthDataAvailable.mockReturnValue(false);
    const error = await source().getWeek({ age: 37 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HealthSourceError);
    expect((error as HealthSourceError).reason).toBe('unsupported');

    lib.isHealthDataAvailable.mockReturnValue(true);
    lib.getRequestStatusForAuthorization.mockResolvedValue(1);
    await expect(source().getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
  });

  it('AC 3: no data at all is empty with a full null week', async () => {
    const result: HealthWeekResult = await source().getWeek({ age: 37 });
    expect(result).toEqual({
      status: 'empty',
      data: {
        today: '2026-12-03',
        readAt: NOW.toISOString(),
        days: ['11-27', '11-28', '11-29', '11-30', '12-01', '12-02', '12-03'].map((d) => ({
          date: `2026-${d}`,
          steps: null,
          zone2Minutes: null,
          heart: null,
        })),
        sleep: null,
        workouts: [],
        vo2Max: null,
        zone2Band: zone2Band(37),
      },
    });
  });

  it('AC 4: one daily step statistic over the week', async () => {
    lib.queryStatisticsCollectionForQuantity.mockResolvedValue([
      { startDate: at(2, 0), sumQuantity: { unit: 'count', quantity: 8123.4 }, sources: [] },
    ]);
    const data = await week();
    expect(lib.queryStatisticsCollectionForQuantity).toHaveBeenCalledTimes(1);
    expect(lib.queryStatisticsCollectionForQuantity).toHaveBeenCalledWith(
      'HKQuantityTypeIdentifierStepCount',
      ['cumulativeSum'],
      new Date(2026, 10, 27),
      { day: 1 },
      { filter: { date: { startDate: new Date(2026, 10, 27), endDate: new Date(2026, 11, 4) } }, unit: 'count' },
    );
    expect(data.days.map((d) => d.steps)).toEqual([null, null, null, null, null, 8123, null]);
  });

  describe('America/Santiago', () => {
    beforeAll(() => setTimeZone('America/Santiago'));
    afterAll(() => setTimeZone(undefined));

    it('AC 5: a skipped midnight moves the anchor to a real midnight; dates stay consecutive', async () => {
      const now = new Date(2026, 8, 12, 12);
      const result = await source(now).getWeek({ age: 37 });
      const anchor: Date = lib.queryStatisticsCollectionForQuantity.mock.calls[0][2];
      expect(anchor.getHours()).toBe(0);
      expect(anchor).toEqual(new Date(2026, 8, 5));
      if (result.status === 'permissionDenied') throw new Error('expected a week');
      expect(result.data.days.map((d) => d.date)).toEqual([
        '2026-09-06',
        '2026-09-07',
        '2026-09-08',
        '2026-09-09',
        '2026-09-10',
        '2026-09-11',
        '2026-09-12',
      ]);
    });
  });

  it('AC 6: heart rate from the day before day 1, per-day heart and zone 2', async () => {
    samplesBy({
      HKQuantityTypeIdentifierHeartRate: [
        { startDate: at(1, 10), quantity: 120 },
        { startDate: at(1, 10, 1), quantity: 125 },
        { startDate: at(2, 23, 59), quantity: 120 },
        { startDate: at(3, 0), quantity: 60 },
      ],
    });
    const data = await week();
    const [, options] = heartCall() as [string, QuantityOptions];
    expect(options).toEqual({
      limit: 0,
      ascending: true,
      unit: 'count/min',
      filter: { date: { startDate: new Date(2026, 10, 26), endDate: new Date(2026, 11, 4) } },
    });
    expect(data.days[4]).toEqual({
      date: '2026-12-01',
      steps: null,
      zone2Minutes: 1,
      heart: { lowBpm: 120, highBpm: 125, restingBpm: null },
    });
    expect(data.days[5].zone2Minutes).toBe(1);
    expect(data.days[6]).toMatchObject({ zone2Minutes: 0, heart: { lowBpm: 60, highBpm: 60, restingBpm: null } });
  });

  it('AC 7: a run with samples fills every workout field', async () => {
    lib.queryWorkoutSamples.mockResolvedValue([
      {
        uuid: 'run-1',
        workoutActivityType: 37,
        startDate: at(3, 8),
        endDate: at(3, 8, 31),
        totalDistance: { unit: 'meters', quantity: 5200.4 },
        metadata: { HKWorkoutBrandName: 'Easy run' },
      },
      { uuid: 'old', workoutActivityType: 37, startDate: at(26 - 30, 23), endDate: at(27 - 30, 1), metadata: {} },
    ]);
    samplesBy({
      HKQuantityTypeIdentifierHeartRate: [
        { startDate: at(3, 8), quantity: 120 },
        { startDate: at(3, 8, 1), quantity: 130 },
      ],
    });
    const data = await week();
    expect(lib.queryWorkoutSamples).toHaveBeenCalledWith({
      limit: 0,
      ascending: false,
      filter: { date: { startDate: new Date(2026, 10, 27), endDate: new Date(2026, 11, 4) } },
    });
    expect(data.workouts).toEqual([
      {
        id: 'run-1',
        kind: 'run',
        title: 'Easy run',
        date: '2026-12-03',
        start: at(3, 8).toISOString(),
        end: at(3, 8, 31).toISOString(),
        minutes: 31,
        distanceMeters: 5200,
        avgBpm: 125,
        zone2Minutes: 1,
        exerciseCount: null,
      },
    ]);
  });

  it('AC 8: latest VO2 max over 30 days, null when none', async () => {
    expect((await week()).vo2Max).toBeNull();
    const [, options] = vo2Call() as [string, QuantityOptions];
    expect(options).toEqual({
      limit: 1,
      ascending: false,
      unit: 'ml/(kg*min)',
      filter: { date: { startDate: new Date(2026, 10, 3), endDate: NOW } },
    });
    samplesBy({ HKQuantityTypeIdentifierVO2Max: [{ startDate: at(1, 9), quantity: 43.04 }] });
    expect(await week()).toMatchObject({ vo2Max: { value: 43, date: '2026-12-01' } });
  });

  it('AC 9: sleep over two nights back; picks the night ending today', async () => {
    lib.queryCategorySamples.mockResolvedValue([
      { value: 3, startDate: at(2, 23), endDate: at(3, 6), sourceRevision: { source: { bundleIdentifier: 'watch' } } },
      { value: 1, startDate: at(1, 23), endDate: at(2, 7), sourceRevision: { source: { bundleIdentifier: 'watch' } } },
    ]);
    const data = await week();
    expect(lib.queryCategorySamples).toHaveBeenCalledWith('HKCategoryTypeIdentifierSleepAnalysis', {
      limit: 0,
      filter: { date: { startDate: new Date(2026, 11, 1), endDate: new Date(2026, 11, 4) } },
    });
    expect(data.sleep).toMatchObject({ end: at(3, 6).toISOString(), minutes: 420 });
  });

  it('AC 12: a failed read rejects once with the fixed message', async () => {
    lib.queryQuantitySamples.mockRejectedValue(new Error('HKError 152 bpm'));
    const error = await source().getWeek({ age: 37 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(HealthSourceError);
    expect((error as Error).message).toBe(READ_FAILED);
    expect(lib.queryQuantitySamples.mock.calls.filter(([id]) => id === 'HKQuantityTypeIdentifierHeartRate')).toHaveLength(1);
  });

  it('AC 12: a failed status query rejects with the fixed message', async () => {
    lib.getRequestStatusForAuthorization.mockRejectedValue(new Error('HKError 152 bpm'));
    const error = await source().getAccess().catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(HealthSourceError);
    expect((error as Error).message).toBe(READ_FAILED);
    expect(lib.getRequestStatusForAuthorization).toHaveBeenCalledTimes(1);
    lib.requestAuthorization.mockRejectedValue(new Error('HKError 152 bpm'));
    await expect(source().requestAccess()).rejects.toThrow(READ_FAILED);
  });
});

describe('getHistoryCount', () => {
  const sleepAt = (from: Date, to: Date) => ({
    value: 1,
    startDate: from,
    endDate: to,
    sourceRevision: { source: { bundleIdentifier: 'phone' } },
  });

  it('AC 11: steps and heart rate count days through daily statistics', async () => {
    lib.queryStatisticsCollectionForQuantity.mockImplementation(async (id: string) =>
      id === 'HKQuantityTypeIdentifierStepCount'
        ? [
            { startDate: new Date(2026, 10, 3), sumQuantity: { unit: 'count', quantity: 10 } }, // before the window
            { startDate: new Date(2026, 10, 4), sumQuantity: { unit: 'count', quantity: 10 } },
            { startDate: new Date(2026, 11, 3), sumQuantity: { unit: 'count', quantity: 10 } },
            { startDate: new Date(2026, 11, 2) },
          ]
        : [{ startDate: new Date(2026, 11, 1), averageQuantity: { unit: 'count/min', quantity: 70 } }],
    );
    await expect(source().getHistoryCount('steps')).resolves.toEqual({ status: 'ok', data: 2 });
    expect(lib.queryStatisticsCollectionForQuantity).toHaveBeenLastCalledWith(
      'HKQuantityTypeIdentifierStepCount',
      ['cumulativeSum'],
      new Date(2026, 10, 4),
      { day: 1 },
      { filter: { date: { startDate: new Date(2026, 10, 4), endDate: new Date(2026, 11, 4) } }, unit: 'count' },
    );
    await expect(source().getHistoryCount('heartRate')).resolves.toEqual({ status: 'ok', data: 1 });
    expect(lib.queryStatisticsCollectionForQuantity).toHaveBeenLastCalledWith(
      'HKQuantityTypeIdentifierHeartRate',
      ['discreteAverage'],
      new Date(2026, 10, 4),
      { day: 1 },
      { filter: { date: { startDate: new Date(2026, 10, 4), endDate: new Date(2026, 11, 4) } }, unit: 'count/min' },
    );
  });

  it('AC 11: workouts are deduped sessions', async () => {
    lib.queryWorkoutSamples.mockResolvedValue([
      { uuid: 'watch', workoutActivityType: 37, startDate: at(3, 7), endDate: at(3, 7, 45), metadata: {} },
      { uuid: 'phone', workoutActivityType: 37, startDate: at(3, 7, 5), endDate: at(3, 7, 40), metadata: {} },
      { uuid: 'other', workoutActivityType: 13, startDate: at(1, 7), endDate: at(1, 8), metadata: {} },
    ]);
    await expect(source().getHistoryCount('workouts')).resolves.toEqual({ status: 'ok', data: 2 });
  });

  it('AC 11: sleep counts distinct wake dates inside the window', async () => {
    lib.queryCategorySamples.mockResolvedValue([
      sleepAt(new Date(2026, 10, 2, 23), new Date(2026, 10, 3, 6)), // wakes before day 1
      sleepAt(new Date(2026, 10, 3, 23), new Date(2026, 10, 4, 6)), // starts the evening before day 1
      sleepAt(at(2, 13), at(2, 14)),
      sleepAt(at(1, 23), at(2, 6)),
    ]);
    await expect(source().getHistoryCount('sleep')).resolves.toEqual({ status: 'ok', data: 2 });
    expect(lib.queryCategorySamples).toHaveBeenCalledWith('HKCategoryTypeIdentifierSleepAnalysis', {
      limit: 0,
      filter: { date: { startDate: new Date(2026, 10, 3), endDate: new Date(2026, 11, 4) } },
    });
  });

  it('AC 11: vo2Max is 1 with any reading; 0 is empty; denied is permissionDenied', async () => {
    samplesBy({ HKQuantityTypeIdentifierVO2Max: [{ startDate: at(1, 9), quantity: 40 }] });
    await expect(source().getHistoryCount('vo2Max')).resolves.toEqual({ status: 'ok', data: 1 });
    lib.queryQuantitySamples.mockResolvedValue([]);
    await expect(source().getHistoryCount('vo2Max')).resolves.toEqual({ status: 'empty' });
    await expect(source().getHistoryCount('steps')).resolves.toEqual({ status: 'empty' });
    lib.getRequestStatusForAuthorization.mockResolvedValue(1);
    await expect(source().getHistoryCount('sleep')).resolves.toEqual({ status: 'permissionDenied' });
  });

  it('AC 11: unsupported rejects with HealthSourceError', async () => {
    lib.isHealthDataAvailable.mockReturnValue(false);
    await expect(source().getHistoryCount('steps')).rejects.toBeInstanceOf(HealthSourceError);
  });
});

describe('openSettings', () => {
  // The React Native preset already mocks Linking, so clear its calls per test.
  const spyOpen = () => {
    const open = jest.spyOn(Linking, 'openSettings');
    open.mockReset();
    return open;
  };

  it('AC 13: opens the app page in Settings once', async () => {
    const open = spyOpen().mockResolvedValue();
    await expect(source().openSettings()).resolves.toBeUndefined();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('AC 13: a failed open is swallowed', async () => {
    const open = spyOpen().mockRejectedValue(new Error('no settings'));
    await expect(source().openSettings()).resolves.toBeUndefined();
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('u4 contract: unavailable rejects with HealthSourceError and opens nothing', async () => {
    const open = spyOpen().mockResolvedValue();
    lib.isHealthDataAvailable.mockReturnValue(false);
    await expect(source().openSettings()).rejects.toBeInstanceOf(HealthSourceError);
    lib.isHealthDataAvailable.mockImplementation(() => {
      throw new Error('native');
    });
    await expect(source().openSettings()).rejects.toBeInstanceOf(HealthSourceError);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('AC 15 getLastDataDate', () => {
  it('is null before a read, the date after an ok week, and survives empty and denied reads', async () => {
    const s = source();
    expect(s.getLastDataDate()).toBeNull();
    lib.queryStatisticsCollectionForQuantity.mockImplementation(async (id: string) =>
      id === 'HKQuantityTypeIdentifierStepCount'
        ? [{ startDate: at(1, 0), sumQuantity: { unit: 'count', quantity: 4120 }, sources: [] }]
        : [],
    );
    await expect(s.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'ok' });
    expect(s.getLastDataDate()).toBe('2026-12-01');

    lib.queryStatisticsCollectionForQuantity.mockResolvedValue([]);
    await expect(s.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'empty' });
    expect(s.getLastDataDate()).toBe('2026-12-01');

    lib.getRequestStatusForAuthorization.mockResolvedValue(1);
    await expect(s.getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
    expect(s.getLastDataDate()).toBe('2026-12-01');
  });
});
