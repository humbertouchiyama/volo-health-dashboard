import { LabsApiClient, type Transport } from '../api-client';
import { createFakeTransport } from '../fake-transport';
import { FIXTURE } from '../fixtures';
import { createMemoryLabsCache, type LabsCache } from '../labs-cache';
import { createRepository } from '../labs-repository';
import { LabsError } from '../types';

const NOW = new Date('2026-12-03T07:40:00Z');
const SAVED = NOW.toISOString();
const A = 'https://a.test';

function setup(opts: { cache?: LabsCache; baseUrl?: string } = {}) {
  const net = { online: true, status: 200, body: JSON.stringify(FIXTURE) };
  const fake = createFakeTransport({ isOnline: async () => net.online, latencyMs: 0, scenario: () => null });
  const transport = jest.fn<ReturnType<Transport>, Parameters<Transport>>(async (req) => {
    const res = await fake(req);
    return net.status === 200 ? { status: 200, body: net.body } : { ...res, status: net.status };
  });
  const cache = opts.cache ?? createMemoryLabsCache();
  const client = new LabsApiClient(opts.baseUrl ?? A, transport);
  const repo = createRepository({ client, cache, now: () => NOW });
  return { net, transport, cache, repo };
}

const reasonOf = (p: Promise<unknown>) =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof LabsError ? e.reason : 'other'),
  );

test('AC 6 online gives network and writes the cache', async () => {
  const { repo, cache, transport } = setup();
  await expect(repo.getReport()).resolves.toEqual({ source: 'network', report: FIXTURE, savedAt: SAVED });
  await expect(cache.read(A)).resolves.toEqual({ baseUrl: A, report: FIXTURE, savedAt: SAVED });
  expect(transport).toHaveBeenCalledTimes(1);
});

test('AC 6 offline afterwards gives the cache with reason offline', async () => {
  const { repo, net, transport } = setup();
  await repo.getReport();
  net.online = false;
  await expect(repo.getReport()).resolves.toEqual({ source: 'cache', report: FIXTURE, savedAt: SAVED, reason: 'offline' });
  expect(transport).toHaveBeenCalledTimes(2);
});

test('AC 6 a 500 with a cache gives reason server', async () => {
  const { repo, net } = setup();
  await repo.getReport();
  net.status = 500;
  await expect(repo.getReport()).resolves.toMatchObject({ source: 'cache', reason: 'server' });
});

test('AC 6 offline with an empty cache rejects offline', async () => {
  const { repo, net } = setup();
  net.online = false;
  expect(await reasonOf(repo.getReport())).toBe('offline');
});

test('AC 6 a body without summary rejects invalid and keeps the earlier entry', async () => {
  const { repo, net, cache } = setup();
  await repo.getReport();
  const { summary: _summary, ...rest } = FIXTURE;
  net.body = JSON.stringify(rest);
  expect(await reasonOf(repo.getReport())).toBe('invalid');
  await expect(cache.read(A)).resolves.toEqual({ baseUrl: A, report: FIXTURE, savedAt: SAVED });
});

test('AC 6 a throwing cache read while offline rejects with the original offline error', async () => {
  const cache: LabsCache = { read: jest.fn(async () => Promise.reject(new Error('disk'))), write: jest.fn(async () => {}), clear: jest.fn(async () => {}) };
  const { repo, net } = setup({ cache });
  net.online = false;
  const err = await repo.getReport().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(LabsError);
  expect((err as LabsError).reason).toBe('offline');
  expect(cache.read).toHaveBeenCalledTimes(1);
});

test('AC 6 a throwing cache write still returns network', async () => {
  const cache: LabsCache = { read: jest.fn(async () => null), write: jest.fn(async () => Promise.reject(new Error('disk'))), clear: jest.fn(async () => {}) };
  const { repo } = setup({ cache });
  await expect(repo.getReport()).resolves.toMatchObject({ source: 'network' });
  expect(cache.write).toHaveBeenCalledTimes(1);
});

test('AC 6 an entry written under base URL A is not served to base URL B', async () => {
  const cache = createMemoryLabsCache();
  await setup({ cache }).repo.getReport();
  const b = setup({ cache, baseUrl: 'https://b.test' });
  b.net.online = false;
  expect(await reasonOf(b.repo.getReport())).toBe('offline');
});

test('AC 1 each getReport makes one transport call, even on failure', async () => {
  const { repo, net, transport } = setup();
  net.status = 500;
  await repo.getReport().catch(() => {});
  expect(transport).toHaveBeenCalledTimes(1);
});
