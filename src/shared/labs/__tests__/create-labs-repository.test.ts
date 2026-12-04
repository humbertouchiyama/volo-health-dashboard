import * as Network from 'expo-network';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

import { setActiveScenario } from '@/shared/visual/scenario';

import { createLabsRepository } from '../create-labs-repository';
import { FAKE_BASE_URL } from '../fake-transport';
import { FIXTURE } from '../fixtures';
import { LabsError } from '../types';

const mockDb = {
  sql: [] as { sql: string; params: string[] }[],
  cipher: true as boolean,
};

jest.mock('expo-sqlite', () => {
  const db = {
    execAsync: jest.fn(async (sql: string) => {
      mockDb.sql.push({ sql, params: [] });
    }),
    getFirstAsync: jest.fn(async (sql: string) => {
      mockDb.sql.push({ sql, params: [] });
      return sql === 'PRAGMA cipher_version' && mockDb.cipher ? { cipher_version: '4.6.1' } : null;
    }),
    runAsync: jest.fn(async (sql: string, ...params: string[]) => {
      mockDb.sql.push({ sql, params });
    }),
    closeAsync: jest.fn(async () => {}),
  };
  return { openDatabaseAsync: jest.fn(async () => db), deleteDatabaseAsync: jest.fn(async () => {}) };
});
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: jest.fn((n: number) => new Uint8Array(n).fill(171)) }));
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
}));

const realFetch = globalThis.fetch;
const reasonOf = (p: Promise<unknown>) =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof LabsError ? e.reason : 'other'),
  );
const inserts = () => mockDb.sql.filter((s) => s.sql.startsWith('INSERT'));

beforeEach(() => {
  mockDb.sql = [];
  mockDb.cipher = true;
  jest.clearAllMocks();
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(FIXTURE), { status: 200 }));
});
afterEach(() => {
  setActiveScenario(null);
  jest.useRealTimers();
  globalThis.fetch = realFetch;
  delete process.env.EXPO_PUBLIC_LABS_API_URL;
});

test('AC 9 with no env the fake transport serves FIXTURE under FAKE_BASE_URL into the encrypted cache', async () => {
  const repo = createLabsRepository({ latencyMs: 0 });
  await expect(repo.getReport()).resolves.toMatchObject({ source: 'network', report: FIXTURE });
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(inserts()).toHaveLength(1);
  expect(inserts()[0].params[0]).toBe(FAKE_BASE_URL);
  expect(mockDb.sql[0].sql).toBe(`PRAGMA key = "x'${'ab'.repeat(32)}'"`);
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('labs-cache-key', 'ab'.repeat(32), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  expect(SQLite.openDatabaseAsync).toHaveBeenCalledWith('labs-cache.db');
});

test('AC 9 an explicit baseUrl uses fetch on /v1/report', async () => {
  const repo = createLabsRepository({ baseUrl: 'https://api.example.test' });
  await expect(repo.getReport()).resolves.toMatchObject({ source: 'network' });
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  expect(jest.mocked(globalThis.fetch).mock.calls[0][0]).toBe('https://api.example.test/v1/report');
});

test('AC 9 EXPO_PUBLIC_LABS_API_URL selects the fetch transport', async () => {
  process.env.EXPO_PUBLIC_LABS_API_URL = 'https://env.example.test';
  await createLabsRepository().getReport();
  expect(jest.mocked(globalThis.fetch).mock.calls[0][0]).toBe('https://env.example.test/v1/report');
});

test('AC 5 AC 9 seeded plus offline, set after construction, serves the cache at local 07:40', async () => {
  const repo = createLabsRepository({ latencyMs: 0 });
  setActiveScenario({ route: null, flags: { network: 'offline', labs: 'seeded' } });
  const snap = await repo.getReport();
  expect(snap).toMatchObject({ source: 'cache', reason: 'offline', report: FIXTURE });
  const saved = new Date(snap.savedAt);
  expect([saved.getFullYear(), saved.getMonth(), saved.getDate(), saved.getHours(), saved.getMinutes()]).toEqual([2026, 11, 3, 7, 40]);
  expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
});

test('AC 5 seeded while online writes nothing to SQLite', async () => {
  const repo = createLabsRepository({ latencyMs: 0 });
  setActiveScenario({ route: null, flags: { network: 'online', labs: 'seeded' } });
  await expect(repo.getReport()).resolves.toMatchObject({ source: 'network' });
  expect(inserts()).toHaveLength(0);
});

test('AC 4 AC 9 labs pending, read at call time, never settles', async () => {
  jest.useFakeTimers();
  const repo = createLabsRepository();
  setActiveScenario({ route: null, flags: { network: 'online', labs: 'pending' } });
  let outcome = 'pending';
  void reasonOf(repo.getReport()).then((r) => (outcome = r));
  await jest.advanceTimersByTimeAsync(60_000);
  expect(outcome).toBe('pending');
});

test('AC 4 AC 9 the offline flag gives offline when nothing is cached', async () => {
  const repo = createLabsRepository({ latencyMs: 0 });
  setActiveScenario({ route: null, flags: { network: 'offline' } });
  expect(await reasonOf(repo.getReport())).toBe('offline');
  expect(Network.getNetworkStateAsync).not.toHaveBeenCalled();
});

test('AC 4 the default isOnline reads expo-network', async () => {
  jest.mocked(Network.getNetworkStateAsync).mockResolvedValueOnce({ isConnected: true, isInternetReachable: false });
  expect(await reasonOf(createLabsRepository({ latencyMs: 0 }).getReport())).toBe('offline');
  expect(Network.getNetworkStateAsync).toHaveBeenCalledTimes(1);
});

test('AC 7 AC 9 with no cipher_version row nothing is written to SQLite', async () => {
  mockDb.cipher = false;
  const repo = createLabsRepository({ latencyMs: 0 });
  await expect(repo.getReport()).resolves.toMatchObject({ source: 'network' });
  expect(inserts()).toHaveLength(0);
  expect(mockDb.sql.some((s) => /CREATE|labs_cache/.test(s.sql))).toBe(false);
});
