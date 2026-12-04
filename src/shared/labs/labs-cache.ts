import { parseLabsReport } from './api-client';
import type { LabsReport } from './types';

export interface CacheDb {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string, ...p: string[]): Promise<T | null>;
  runAsync(sql: string, ...p: string[]): Promise<unknown>;
  closeAsync(): Promise<void>;
}
export interface LabsCacheDeps {
  openDb(): Promise<CacheDb>;
  deleteDb(): Promise<void>;
  getKey(): Promise<string | null>;
  setKey(hex: string): Promise<void>;
  randomHex(bytes: number): string;
}
export interface CacheEntry {
  baseUrl: string;
  report: LabsReport;
  savedAt: string;
}
export interface LabsCache {
  read(baseUrl: string): Promise<CacheEntry | null>;
  write(e: CacheEntry): Promise<void>;
  clear(): Promise<void>;
}

export const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

const KEY_HEX = /^[0-9a-f]{64}$/;
const CREATE =
  'CREATE TABLE IF NOT EXISTS labs_cache (id INTEGER PRIMARY KEY CHECK (id = 1), base_url TEXT NOT NULL, body TEXT NOT NULL, saved_at TEXT NOT NULL)';

const validSavedAt = (s: string) => ISO_INSTANT.test(s) && Number.isFinite(Date.parse(s));

// Memory-only cache, used when the encrypted one cannot be used (spec 06 AC 7).
export function createMemoryLabsCache(): LabsCache & { held(): CacheEntry | null } {
  let entry: CacheEntry | null = null;
  return {
    held: () => entry,
    async read(baseUrl) {
      return entry && entry.baseUrl === baseUrl && validSavedAt(entry.savedAt) ? entry : null;
    },
    async write(e) {
      entry = e;
    },
    async clear() {
      entry = null;
    },
  };
}

async function getOrCreateKey(deps: LabsCacheDeps): Promise<string> {
  let key = await deps.getKey();
  if (key === null) {
    key = deps.randomHex(32);
    await deps.setKey(key);
  }
  if (!KEY_HEX.test(key)) throw new Error('bad cache key');
  return key;
}

async function prepare(db: CacheDb, key: string): Promise<'ready' | 'plain' | 'unreadable'> {
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  if ((await db.getFirstAsync('PRAGMA cipher_version')) === null) return 'plain';
  try {
    await db.execAsync('SELECT count(*) FROM sqlite_master');
  } catch {
    return 'unreadable';
  }
  await db.execAsync(CREATE);
  return 'ready';
}

// Null means memory for good: no SQLCipher, or unreadable after a reset. Never plaintext (spec 06 AC 7).
async function openEncrypted(deps: LabsCacheDeps): Promise<CacheDb | null> {
  const key = await getOrCreateKey(deps);
  for (let attempt = 0; ; attempt += 1) {
    const db = await deps.openDb();
    const found = await prepare(db, key).catch(async (e: unknown) => {
      await db.closeAsync().catch(() => {});
      throw e;
    });
    if (found === 'ready') return db;
    await db.closeAsync().catch(() => {});
    if (found === 'plain' || attempt > 0) return null;
    await deps.deleteDb();
  }
}

async function insert(db: CacheDb, e: CacheEntry): Promise<void> {
  await db.runAsync(
    'INSERT OR REPLACE INTO labs_cache (id, base_url, body, saved_at) VALUES (1, ?, ?, ?)',
    e.baseUrl,
    JSON.stringify(e.report),
    e.savedAt,
  );
}

export function createLabsCache(deps: LabsCacheDeps): LabsCache {
  let opened: Promise<{ db: CacheDb } | { memory: LabsCache }> | null = null;
  const standIn = createMemoryLabsCache();
  // A report saved while an open failed moves to the file once it opens.
  const adopt = async (db: CacheDb) => {
    const held = standIn.held();
    if (held) await insert(db, held).catch(() => {});
    return { db };
  };
  const backend = () =>
    (opened ??= openEncrypted(deps).then<{ db: CacheDb } | { memory: LabsCache }, { memory: LabsCache }>(
      (db) => (db ? adopt(db) : { memory: standIn }),
      () => {
        opened = null; // a passing failure: the next call tries the file again
        return { memory: standIn };
      },
    ));

  return {
    async read(baseUrl) {
      const b = await backend();
      if ('memory' in b) return b.memory.read(baseUrl);
      const row = await b.db.getFirstAsync<{ base_url: string; body: string; saved_at: string }>(
        'SELECT base_url, body, saved_at FROM labs_cache WHERE id = 1',
      );
      if (!row || row.base_url !== baseUrl || !validSavedAt(row.saved_at)) return null;
      try {
        return { baseUrl, report: parseLabsReport(row.body), savedAt: row.saved_at };
      } catch {
        await b.db.runAsync('DELETE FROM labs_cache WHERE id = 1').catch(() => {});
        return null;
      }
    },
    async write(e) {
      const b = await backend();
      if ('memory' in b) return b.memory.write(e);
      await insert(b.db, e);
    },
    async clear() {
      const b = await backend();
      if ('memory' in b) return b.memory.clear();
      await b.db.runAsync('DELETE FROM labs_cache WHERE id = 1');
    },
  };
}
