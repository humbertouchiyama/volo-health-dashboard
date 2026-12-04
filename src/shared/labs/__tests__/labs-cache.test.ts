import { FIXTURE } from '../fixtures';
import { createLabsCache, createMemoryLabsCache, type CacheDb, type LabsCacheDeps } from '../labs-cache';

type Row = { base_url: string; body: string; saved_at: string };

function fakeEnv(opts: { cipher?: boolean; probeFailures?: number; openFails?: boolean } = {}) {
  const sql: string[] = [];
  const state = { row: null as Row | null, probeFailures: opts.probeFailures ?? 0, key: null as string | null };
  const db: CacheDb = {
    execAsync: jest.fn(async (s: string) => {
      sql.push(s);
      if (s.startsWith('SELECT count(*) FROM sqlite_master') && state.probeFailures > 0) {
        state.probeFailures -= 1;
        throw new Error('file is not a database');
      }
    }),
    getFirstAsync: jest.fn(async (s: string) => {
      sql.push(s);
      if (s === 'PRAGMA cipher_version') return opts.cipher === false ? null : { cipher_version: '4.6.1' };
      return state.row;
    }) as CacheDb['getFirstAsync'],
    runAsync: jest.fn(async (s: string, ...p: string[]) => {
      sql.push(s);
      if (s.startsWith('INSERT OR REPLACE')) state.row = { base_url: p[0], body: p[1], saved_at: p[2] };
      if (s.startsWith('DELETE')) state.row = null;
    }),
    closeAsync: jest.fn(async () => {}),
  };
  const deps: LabsCacheDeps = {
    openDb: jest.fn(async () => {
      if (opts.openFails) throw new Error('cannot open');
      return db;
    }),
    deleteDb: jest.fn(async () => {}),
    getKey: jest.fn(async () => state.key),
    setKey: jest.fn(async (hex: string) => {
      state.key = hex;
    }),
    randomHex: jest.fn((bytes: number) => 'ab'.repeat(bytes)),
  };
  return { sql, state, db, deps };
}

const A = 'https://a.test';
const SAVED = '2026-12-03T07:40:00.000Z';
const entry = { baseUrl: A, report: FIXTURE, savedAt: SAVED };

test('AC 7 PRAGMA key with the hex key runs before any other statement', async () => {
  const env = fakeEnv();
  await createLabsCache(env.deps).read(A);
  expect(env.sql[0]).toBe(`PRAGMA key = "x'${'ab'.repeat(32)}'"`);
  expect(env.sql[1]).toBe('PRAGMA cipher_version');
});

test('AC 7 the key is created once and reused across sessions', async () => {
  const env = fakeEnv();
  const first = createLabsCache(env.deps);
  await first.write(entry);
  await first.read(A);
  await createLabsCache(env.deps).read(A);
  expect(env.deps.randomHex).toHaveBeenCalledTimes(1);
  expect(env.deps.randomHex).toHaveBeenCalledWith(32);
  expect(env.deps.setKey).toHaveBeenCalledTimes(1);
  expect(env.deps.openDb).toHaveBeenCalledTimes(2);
});

test('AC 7 a malformed stored key fails closed to memory', async () => {
  const env = fakeEnv();
  env.state.key = 'not-hex';
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(env.sql).toEqual([]);
  expect(await cache.read(A)).toEqual(entry);
});

test('AC 7 no cipher_version row: nothing touches the file, memory still round-trips', async () => {
  const env = fakeEnv({ cipher: false });
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(await cache.read(A)).toEqual(entry);
  expect(env.sql.some((s) => /CREATE|INSERT|labs_cache|sqlite_master/.test(s))).toBe(false);
  expect(env.db.runAsync).not.toHaveBeenCalled();
  expect(env.db.closeAsync).toHaveBeenCalled();
});

test('AC 7 an unreadable file is deleted and recreated once', async () => {
  const env = fakeEnv({ probeFailures: 1 });
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(env.deps.deleteDb).toHaveBeenCalledTimes(1);
  expect(await cache.read(A)).toEqual(entry);
  expect(env.sql.filter((s) => s.startsWith('CREATE TABLE IF NOT EXISTS labs_cache'))).toHaveLength(1);
  expect(env.db.runAsync).toHaveBeenCalled();
});

test('AC 7 a file still unreadable after reset falls back to memory', async () => {
  const env = fakeEnv({ probeFailures: 2 });
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(env.deps.deleteDb).toHaveBeenCalledTimes(1);
  expect(env.db.runAsync).not.toHaveBeenCalled();
  expect(await cache.read(A)).toEqual(entry);
});

test('AC 7 openDb rejecting gives a working memory cache', async () => {
  const env = fakeEnv({ openFails: true });
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(await cache.read(A)).toEqual(entry);
});

test('AC 7 a passing open failure is tried again and reaches the file', async () => {
  const env = fakeEnv();
  jest.mocked(env.deps.openDb).mockRejectedValueOnce(new Error('busy'));
  const cache = createLabsCache(env.deps);
  expect(await cache.read(A)).toBeNull();
  await cache.write(entry);
  expect(env.state.row?.base_url).toBe(A);
});

test('AC 7 a report saved while the open failed reaches the file', async () => {
  const env = fakeEnv();
  jest.mocked(env.deps.openDb).mockRejectedValueOnce(new Error('busy'));
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(await cache.read(A)).toEqual(entry);
  expect(env.state.row?.saved_at).toBe(SAVED);
});

test('AC 7 an open that fails after the file is opened closes it', async () => {
  const env = fakeEnv();
  jest.mocked(env.db.execAsync).mockRejectedValueOnce(new Error('busy'));
  await createLabsCache(env.deps).read(A);
  expect(env.db.closeAsync).toHaveBeenCalledTimes(1);
});

test('AC 7 a file unreadable after its reset is not opened or reset again', async () => {
  const env = fakeEnv({ probeFailures: 2 });
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  await cache.read(A);
  expect(env.deps.openDb).toHaveBeenCalledTimes(2);
  expect(env.deps.deleteDb).toHaveBeenCalledTimes(1);
});

test('AC 7 a row from another base URL reads as null', async () => {
  const env = fakeEnv();
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  expect(await cache.read('https://b.test')).toBeNull();
  expect(await cache.read(A)).toEqual(entry);
});

test.each(['03/12/2026 07:40', '2026-12-03T07:40', '2026-13-45T99:99:99Z'])('AC 2 saved_at %s reads as null', async (savedAt) => {
  const env = fakeEnv();
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  env.state.row = { base_url: A, body: JSON.stringify(FIXTURE), saved_at: savedAt };
  expect(await cache.read(A)).toBeNull();
});

test('AC 6 a corrupt body reads as null and the row is deleted', async () => {
  const env = fakeEnv();
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  env.state.row = { base_url: A, body: '{"version":1}', saved_at: SAVED };
  expect(await cache.read(A)).toBeNull();
  expect(env.state.row).toBeNull();
});

test('clear removes the entry', async () => {
  const env = fakeEnv();
  const cache = createLabsCache(env.deps);
  await cache.write(entry);
  await cache.clear();
  expect(await cache.read(A)).toBeNull();
});

test('memory cache applies the base-URL and savedAt rules', async () => {
  const cache = createMemoryLabsCache();
  expect(await cache.read(A)).toBeNull();
  await cache.write(entry);
  expect(await cache.read('https://b.test')).toBeNull();
  expect(await cache.read(A)).toEqual(entry);
  await cache.write({ ...entry, savedAt: '2026-12-03T07:40' });
  expect(await cache.read(A)).toBeNull();
  await cache.write(entry);
  await cache.clear();
  expect(await cache.read(A)).toBeNull();
});
