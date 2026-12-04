import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

import { getActiveScenario } from '@/shared/visual/scenario';

import { LabsApiClient, fetchTransport } from './api-client';
import { FAKE_BASE_URL, createFakeTransport } from './fake-transport';
import { FIXTURE } from './fixtures';
import { createLabsCache, type LabsCache } from './labs-cache';
import { createRepository, type LabsRepository } from './labs-repository';

const DB_NAME = 'labs-cache.db';
const KEY_NAME = 'labs-cache-key';
const KEY_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

async function defaultIsOnline(): Promise<boolean> {
  const s = await Network.getNetworkStateAsync();
  return s.isConnected !== false && s.isInternetReachable !== false;
}

// The only file that touches native storage, crypto and network state (spec 06 Change).
function sqliteCache(): LabsCache {
  return createLabsCache({
    openDb: () => SQLite.openDatabaseAsync(DB_NAME),
    deleteDb: () => SQLite.deleteDatabaseAsync(DB_NAME),
    getKey: () => SecureStore.getItemAsync(KEY_NAME, KEY_OPTIONS),
    setKey: (hex) => SecureStore.setItemAsync(KEY_NAME, hex, KEY_OPTIONS),
    randomHex: (bytes) => Array.from(Crypto.getRandomBytes(bytes), (b) => b.toString(16).padStart(2, '0')).join(''),
  });
}

// labs: 'seeded' serves FIXTURE saved at local 07:40 on 3 Dec and writes nothing (spec 06 AC 5).
function seededCache(inner: LabsCache): LabsCache {
  const seeded = () => getActiveScenario()?.flags.labs === 'seeded';
  return {
    read: async (baseUrl) =>
      seeded() ? { baseUrl: FAKE_BASE_URL, report: FIXTURE, savedAt: new Date(2026, 11, 3, 7, 40).toISOString() } : inner.read(baseUrl),
    write: async (e) => (seeded() ? undefined : inner.write(e)),
    clear: () => inner.clear(),
  };
}

export function createLabsRepository(
  opts: { latencyMs?: number; isOnline?: () => Promise<boolean>; baseUrl?: string } = {},
): LabsRepository {
  const { latencyMs, isOnline = defaultIsOnline, baseUrl = process.env.EXPO_PUBLIC_LABS_API_URL } = opts;
  const now = () => new Date();
  if (baseUrl) return createRepository({ client: new LabsApiClient(baseUrl, fetchTransport), cache: sqliteCache(), now });
  const client = new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline, latencyMs }));
  return createRepository({ client, cache: seededCache(sqliteCache()), now });
}
