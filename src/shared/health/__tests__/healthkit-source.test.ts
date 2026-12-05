/** @jest-environment ./jest/time-zone-environment.js */
import * as HealthKit from '@kingstinct/react-native-healthkit';
import { Linking } from 'react-native';

import { memoryConnectionStore, type ConnectionStore } from '../connection-store';
import { HealthSourceError } from '../health-repository';
import { HealthKitSource } from '../healthkit-source';
import { DISCONNECT_FAILED, HEALTH_DATA_TYPES, READ_FAILED, type HealthWeek, type HealthWeekResult } from '../types';
import { zone2Band } from '../zone2';

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js
const FILE_ZONE = 'America/Sao_Paulo'; // volo-c1 u1
setTimeZone(FILE_ZONE);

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
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierVO2Max',
  'HKWorkoutTypeIdentifier',
];
const NOW = new Date(2026, 11, 3, 18, 30);
const at = (d: number, h: number, min = 0) => new Date(2026, 11, d, h, min);
const source = (now = NOW, store: ConnectionStore = memoryConnectionStore()) => new HealthKitSource({ now: () => now, store });
const GRANTED = { status: 'granted', types: HEALTH_DATA_TYPES, pastData: 'notOffered' };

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
  it('AC 1: asks once for the seven reads and nothing to share', async () => {
    await expect(source().requestAccess()).resolves.toEqual(GRANTED);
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
      await expect(source()[member]()).resolves.toEqual(GRANTED);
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
        sleepNights: 0,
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
    afterAll(() => setTimeZone(FILE_ZONE));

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

  it('AC 9: sleep over seven nights back; picks the night ending today', async () => {
    lib.queryCategorySamples.mockResolvedValue([
      { value: 3, startDate: at(2, 23), endDate: at(3, 6), sourceRevision: { source: { bundleIdentifier: 'watch' } } },
      { value: 1, startDate: at(1, 23), endDate: at(2, 7), sourceRevision: { source: { bundleIdentifier: 'watch' } } },
    ]);
    const data = await week();
    expect(lib.queryCategorySamples).toHaveBeenCalledWith('HKCategoryTypeIdentifierSleepAnalysis', {
      limit: 0,
      filter: { date: { startDate: new Date(2026, 10, 26), endDate: new Date(2026, 11, 4) } },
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

const sleepSample = (from: Date, to: Date) => ({
  value: 1,
  startDate: from,
  endDate: to,
  sourceRevision: { source: { bundleIdentifier: 'phone' } },
});
const restingCall = () => lib.queryQuantitySamples.mock.calls.find(([id]) => id === 'HKQuantityTypeIdentifierRestingHeartRate');
const anyQuery = () =>
  [lib.queryStatisticsCollectionForQuantity, lib.queryQuantitySamples, lib.queryCategorySamples, lib.queryWorkoutSamples].some(
    (mock) => mock.mock.calls.length > 0,
  );

describe('u7 access and connection', () => {
  it('AC 1 READS include RestingHeartRate; requestAccess(["steps"]) asks all seven; [] asks nothing', async () => {
    await expect(source().requestAccess(['steps'])).resolves.toEqual(GRANTED);
    expect(lib.requestAuthorization).toHaveBeenCalledWith({ toRead: expect.arrayContaining(READS) });
    expect(lib.requestAuthorization.mock.calls[0][0].toRead).toHaveLength(7);
    lib.requestAuthorization.mockClear();
    await expect(source().requestAccess([])).resolves.toEqual(GRANTED);
    expect(lib.requestAuthorization).not.toHaveBeenCalled();
  });

  it('AC 7 status evaluated before the stopped filter', async () => {
    const store = memoryConnectionStore({ stopped: true });
    lib.getRequestStatusForAuthorization.mockResolvedValue(HealthKit.AuthorizationRequestStatus.shouldRequest);
    await expect(source(NOW, store).requestAccess()).resolves.toEqual({ status: 'denied', stopped: true });
    expect(lib.requestAuthorization).toHaveBeenCalledTimes(1);
    expect((await store.read()).stopped).toBe(true);

    lib.getRequestStatusForAuthorization.mockResolvedValue(HealthKit.AuthorizationRequestStatus.unnecessary);
    await expect(source(NOW, store).getAccess()).resolves.toEqual({ status: 'denied', stopped: true });
    await expect(source(NOW, store).requestAccess()).resolves.toEqual(GRANTED);
    expect(await store.read()).toEqual({ stopped: false, pastDataAsked: false });
  });

  it('AC 7 not stopped and not granted stays plain denied', async () => {
    lib.getRequestStatusForAuthorization.mockResolvedValue(HealthKit.AuthorizationRequestStatus.shouldRequest);
    await expect(source().requestAccess()).resolves.toEqual({ status: 'denied' });
  });

  it('AC 3 pastData notOffered; AC 4 requestPastData asks nothing', async () => {
    const store = memoryConnectionStore();
    await expect(source(NOW, store).getAccess()).resolves.toMatchObject({ pastData: 'notOffered' });
    await expect(source(NOW, store).requestPastData()).resolves.toEqual(GRANTED);
    expect(lib.requestAuthorization).not.toHaveBeenCalled();
    expect(await store.read()).toEqual({ stopped: false, pastDataAsked: false });
  });

  it('AC 4 unsupported requestPastData rejects HealthSourceError', async () => {
    lib.isHealthDataAvailable.mockReturnValue(false);
    await expect(source().requestPastData()).rejects.toBeInstanceOf(HealthSourceError);
  });

  it('AC 5 AC 6 disconnect saves the flag only; stopped reads nothing', async () => {
    const store = memoryConnectionStore({ pastDataAsked: true });
    const s = source(NOW, store);
    await expect(s.disconnect()).resolves.toBeUndefined();
    expect(await store.read()).toEqual({ stopped: true, pastDataAsked: false });
    expect(lib.requestAuthorization).not.toHaveBeenCalled();
    await expect(s.getAccess()).resolves.toEqual({ status: 'denied', stopped: true });
    await expect(s.getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
    await expect(s.getHistoryCount('steps')).resolves.toEqual({ status: 'permissionDenied' });
    await expect(s.getHistoryCount('sleep', { since: '2026-02-10' })).resolves.toEqual({ status: 'permissionDenied' });
    expect(anyQuery()).toBe(false);
  });

  it('AC 6 unsupported wins over stopped', async () => {
    const store = memoryConnectionStore({ stopped: true });
    lib.isHealthDataAvailable.mockReturnValue(false);
    await expect(source(NOW, store).getAccess()).resolves.toEqual({ status: 'unsupported' });
    await expect(source(NOW, store).getWeek({ age: 37 })).rejects.toBeInstanceOf(HealthSourceError);
  });

  it('AC 5 a failed save rejects DISCONNECT_FAILED', async () => {
    const store: ConnectionStore = { read: jest.fn(), write: () => Promise.reject(new Error('keychain')) };
    await expect(source(NOW, store).disconnect()).rejects.toThrow(new Error(DISCONNECT_FAILED));
  });

  it('AC 6 a failing flag read rejects READ_FAILED', async () => {
    const broken: ConnectionStore = {
      read: () => Promise.reject(new Error('keychain')),
      write: () => Promise.reject(new Error('keychain')),
    };
    for (const run of [
      () => source(NOW, broken).getAccess(),
      () => source(NOW, broken).requestAccess(),
      () => source(NOW, broken).getWeek({ age: 37 }),
      () => source(NOW, broken).getHistoryCount('steps'),
    ]) {
      await expect(run()).rejects.toThrow(new Error(READ_FAILED));
    }
    expect(anyQuery()).toBe(false);
    const failingWrite: ConnectionStore = {
      read: async () => ({ stopped: true, pastDataAsked: false }),
      write: () => Promise.reject(new Error('keychain')),
    };
    await expect(source(NOW, failingWrite).requestAccess()).rejects.toThrow(new Error(READ_FAILED));
  });
});

describe('u7 week', () => {
  it('AC 8 resting from RestingHeartRate samples', async () => {
    samplesBy({
      HKQuantityTypeIdentifierHeartRate: [
        { startDate: at(2, 9), quantity: 80 },
        { startDate: at(3, 9), quantity: 80 },
      ],
      HKQuantityTypeIdentifierRestingHeartRate: [
        { startDate: at(3, 6), quantity: 58 },
        { startDate: at(3, 7), quantity: 55.6 },
        { startDate: at(2, 23, 30), quantity: 61 },
      ],
    });
    const data = await week();
    expect(data.days.map((d) => d.heart?.restingBpm ?? null)).toEqual([null, null, null, null, null, 61, 56]);
    const [, options] = restingCall() as [string, QuantityOptions];
    expect(options).toEqual({
      limit: 0,
      ascending: true,
      unit: 'count/min',
      filter: { date: { startDate: new Date(2026, 10, 27), endDate: new Date(2026, 11, 4) } },
    });
  });

  it('Q1 heart rate samples alone never set resting', async () => {
    samplesBy({
      HKQuantityTypeIdentifierHeartRate: Array.from({ length: 40 }, (_, i) => ({ startDate: at(3, 9, i), quantity: 50 + i })),
    });
    expect((await week()).days[6].heart?.restingBpm).toBeNull();
  });

  it('AC 9 sleep query covers 7 nights', async () => {
    lib.queryCategorySamples.mockResolvedValue([
      sleepSample(at(26 - 30, 23), new Date(2026, 10, 27, 6)),
      sleepSample(new Date(2026, 10, 25, 23), new Date(2026, 10, 26, 6)), // wakes before day 1
      sleepSample(new Date(2026, 10, 30, 23), at(1, 6)),
      sleepSample(at(2, 23), at(3, 6)),
    ]);
    const data = await week();
    const [, options] = lib.queryCategorySamples.mock.calls[0];
    expect(options.filter.date.startDate).toEqual(new Date(2026, 10, 26));
    expect(data.sleepNights).toBe(3);
    expect(data.sleep?.end).toBe(at(3, 6).toISOString());
  });

  it('AC 9 AC 10 only an old night: ok, sleep null, lastData kept', async () => {
    lib.queryCategorySamples.mockResolvedValue([sleepSample(new Date(2026, 10, 29, 23), new Date(2026, 10, 30, 6))]);
    const s = source();
    const result = await s.getWeek({ age: 37 });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.data.sleep).toBeNull();
    expect(result.data.sleepNights).toBe(1);
    expect(s.getLastDataDate()).toBe('2026-11-30');
  });
});

describe('u7 counts from a date', () => {
  it('AC 11 since window for steps and sleep', async () => {
    await source().getHistoryCount('steps', { since: '2026-02-10' });
    expect(lib.queryStatisticsCollectionForQuantity).toHaveBeenLastCalledWith(
      'HKQuantityTypeIdentifierStepCount',
      ['cumulativeSum'],
      new Date(2026, 1, 10),
      { day: 1 },
      { filter: { date: { startDate: new Date(2026, 1, 10), endDate: new Date(2026, 11, 4) } }, unit: 'count' },
    );
    lib.queryCategorySamples.mockResolvedValue([
      sleepSample(new Date(2026, 1, 8, 23), new Date(2026, 1, 9, 6)), // before since
      sleepSample(new Date(2026, 1, 9, 23), new Date(2026, 1, 10, 6)),
      sleepSample(new Date(2026, 5, 9, 23), new Date(2026, 5, 10, 6)),
    ]);
    await expect(source().getHistoryCount('sleep', { since: '2026-02-10' })).resolves.toEqual({ status: 'ok', data: 2 });
    expect(lib.queryCategorySamples).toHaveBeenCalledWith('HKCategoryTypeIdentifierSleepAnalysis', {
      limit: 0,
      filter: { date: { startDate: new Date(2026, 1, 9), endDate: new Date(2026, 11, 4) } },
    });
  });

  it('AC 11 since on a skipped midnight, clock 23:30', async () => {
    expect(new Date(2018, 10, 4).getHours()).toBe(1);
    const now = new Date(2018, 10, 10, 23, 30);
    lib.queryStatisticsCollectionForQuantity.mockResolvedValue(
      [3, 4, 5, 6, 7, 8, 9, 10].map((d) => ({ startDate: new Date(2018, 10, d), sumQuantity: { unit: 'count', quantity: 10 } })),
    );
    await expect(source(now).getHistoryCount('steps', { since: '2018-11-04' })).resolves.toEqual({ status: 'ok', data: 7 });
    const anchor: Date = lib.queryStatisticsCollectionForQuantity.mock.calls[0][2];
    expect(anchor).toEqual(new Date(2018, 10, 3));
  });

  it('AC 11 since after today is empty with no query', async () => {
    await expect(source().getHistoryCount('steps', { since: '2026-12-04' })).resolves.toEqual({ status: 'empty' });
    expect(anyQuery()).toBe(false);
  });

  it('AC 11 restingHeartRate counts distinct local dates', async () => {
    samplesBy({
      HKQuantityTypeIdentifierRestingHeartRate: [
        { startDate: new Date(2026, 10, 20, 6), quantity: 58 },
        { startDate: new Date(2026, 10, 20, 23, 30), quantity: 57 },
        { startDate: at(1, 6), quantity: 56 },
      ],
    });
    await expect(source().getHistoryCount('restingHeartRate')).resolves.toEqual({ status: 'ok', data: 2 });
    const [, options] = restingCall() as [string, QuantityOptions];
    expect(options.filter.date).toEqual({ startDate: new Date(2026, 10, 4), endDate: new Date(2026, 11, 4) });
  });

  it('AC 11 a malformed since rejects READ_FAILED', async () => {
    await expect(source().getHistoryCount('steps', { since: 'Feb 10' })).rejects.toThrow(new Error(READ_FAILED));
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
