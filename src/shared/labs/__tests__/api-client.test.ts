import type { Scenario } from '@/shared/visual/scenario';

import { FETCH_TIMEOUT_MS, LabsApiClient, fetchTransport, parseLabsReport, type Transport } from '../api-client';
import { FAKE_BASE_URL, createFakeTransport } from '../fake-transport';
import { FIXTURE } from '../fixtures';
import { LabsError } from '../types';

const ok = (body: unknown): Transport => jest.fn(async () => ({ status: 200, body: JSON.stringify(body) }));
const mutated = (edit: (r: Record<string, unknown>) => void) => {
  const copy = JSON.parse(JSON.stringify(FIXTURE)) as Record<string, unknown>;
  edit(copy);
  return copy;
};
const reasonOf = (p: Promise<unknown>) =>
  p.then(
    () => 'resolved',
    (e: unknown) => (e instanceof LabsError ? e.reason : 'other'),
  );

describe('LabsApiClient', () => {
  test('AC 1 trailing slash is normalised and one call makes one GET', async () => {
    const t = ok(FIXTURE);
    await new LabsApiClient('https://x.test/', t).getReport();
    expect(t).toHaveBeenCalledTimes(1);
    expect(t).toHaveBeenCalledWith({ method: 'GET', url: 'https://x.test/v1/report' });
  });

  test('AC 1 500 gives server with exactly one transport call', async () => {
    const t: Transport = jest.fn(async () => ({ status: 500, body: 'secret 52 U/L' }));
    const err = await new LabsApiClient('https://x.test', t).getReport().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LabsError);
    expect((err as LabsError).reason).toBe('server');
    expect((err as LabsError).message).not.toContain('52');
    expect(t).toHaveBeenCalledTimes(1);
  });

  test('AC 1 a non-LabsError transport throw becomes offline', async () => {
    const t: Transport = async () => {
      throw new Error('boom');
    };
    expect(await reasonOf(new LabsApiClient('https://x.test', t).getReport())).toBe('offline');
  });

  test.each([
    ['not json', 'not json'],
    ['version 2', JSON.stringify({ version: 2 })],
    ['no summary', JSON.stringify(mutated((r) => delete r.summary))],
    ['sleepGoal as string', JSON.stringify(mutated((r) => ((r.plan as Record<string, unknown>).sleepGoalMinutes = '480')))],
    ['7 areas', JSON.stringify(mutated((r) => (r.areas as unknown[]).pop()))],
    ['bad status', JSON.stringify(mutated((r) => ((r.areas as Record<string, unknown>[])[0].status = 'great')))],
    ['short scores', JSON.stringify(mutated((r) => ((r.areas as Record<string, unknown>[])[0].scores = [1, 2, 3])))],
    ['optimalLow string', JSON.stringify(mutated((r) => ((r.markers as Record<string, unknown>[])[0].optimalLow = '7')))],
    ['coaching planItem', JSON.stringify(mutated((r) => (((r.summary as Record<string, Record<string, unknown>>).coaching).planItem = 'yoga')))],
    ['3 actions', JSON.stringify(mutated((r) => ((r.areas as Record<string, unknown>[])[0].actions = ['a', 'b', 'c'])))],
    ['duplicate area id', JSON.stringify(mutated((r) => ((r.areas as Record<string, unknown>[])[1].id = 'longevity')))],
    ['short marker values', JSON.stringify(mutated((r) => ((r.markers as Record<string, unknown>[])[0].values = [1, 2, 3])))],
    ['marker without description', JSON.stringify(mutated((r) => delete (r.markers as Record<string, unknown>[])[0].description))],
    ['no firstInsight', JSON.stringify(mutated((r) => delete (r.summary as Record<string, unknown>).firstInsight))],
  ])('AC 1 %s gives invalid without the body in the message', async (_, body) => {
    const err = await new LabsApiClient('https://x.test', async () => ({ status: 200, body })).getReport().catch((e: unknown) => e);
    expect((err as LabsError).reason).toBe('invalid');
    expect((err as LabsError).message).toBe('Labs request failed: invalid');
  });

  test.each(['2026-02-30', '2026-11-18T00:00:00Z'])('AC 2 drawnOn %s is invalid', (drawnOn) => {
    const body = JSON.stringify(mutated((r) => ((r.tests as Record<string, unknown>[])[0].drawnOn = drawnOn)));
    expect(() => parseLabsReport(body)).toThrow(new LabsError('invalid'));
  });

  test.each(['2027-01-12T08:00Z', '2027-01-12T08:00+01:00', '2027-02-30T08:00', '2027-01-12'])('AC 2 nextDraw.at %s is invalid', (at) => {
    const body = JSON.stringify(mutated((r) => ((r.nextDraw as Record<string, unknown>).at = at)));
    expect(() => parseLabsReport(body)).toThrow(LabsError);
  });
});

describe('fetchTransport', () => {
  const realFetch = globalThis.fetch;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
  });

  test('AC 3 a network TypeError gives offline', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    expect(await reasonOf(fetchTransport({ method: 'GET', url: 'https://x.test/v1/report' }))).toBe('offline');
  });

  test('AC 3 aborts after 15,000 ms and gives offline, not before', async () => {
    globalThis.fetch = jest.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    let outcome = 'pending';
    void reasonOf(fetchTransport({ method: 'GET', url: 'https://x.test/v1/report' })).then((r) => (outcome = r));
    await jest.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS - 1);
    expect(outcome).toBe('pending');
    await jest.advanceTimersByTimeAsync(1);
    expect(outcome).toBe('offline');
  });

  test('AC 3 returns status and body', async () => {
    globalThis.fetch = jest.fn(async () => new Response('hello', { status: 201 }));
    await expect(fetchTransport({ method: 'GET', url: 'https://x.test/v1/report' })).resolves.toEqual({ status: 201, body: 'hello' });
  });

  test('the request forbids the native HTTP cache from storing the report', async () => {
    const f = jest.fn(async (_url: unknown, _init?: RequestInit) => new Response('{}', { status: 200 }));
    globalThis.fetch = f;
    await fetchTransport({ method: 'GET', url: 'https://x.test/v1/report' });
    expect(f.mock.calls[0][1]?.headers).toEqual({ 'Cache-Control': 'no-store' });
  });
});

describe('createFakeTransport', () => {
  afterEach(() => jest.useRealTimers());
  const scenario = (flags: Scenario['flags']) => (): Scenario => ({ route: null, flags });
  const req = { method: 'GET' as const, url: `${FAKE_BASE_URL}/v1/report` };

  test('AC 4 resolves at 800 ms, not at 799 ms', async () => {
    jest.useFakeTimers();
    const t = createFakeTransport({ isOnline: async () => true, scenario: () => null });
    let done = false;
    void t(req).then(() => (done = true));
    await jest.advanceTimersByTimeAsync(799);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });

  test('AC 4 an offline device gives offline', async () => {
    const t = createFakeTransport({ isOnline: async () => false, latencyMs: 0, scenario: () => null });
    expect(await reasonOf(t(req))).toBe('offline');
  });

  test('AC 4 the offline flag gives offline without asking isOnline', async () => {
    const isOnline = jest.fn(async () => true);
    const t = createFakeTransport({ isOnline, latencyMs: 0, scenario: scenario({ network: 'offline' }) });
    expect(await reasonOf(t(req))).toBe('offline');
    expect(isOnline).not.toHaveBeenCalled();
  });

  test('AC 4 pending never settles', async () => {
    jest.useFakeTimers();
    const t = createFakeTransport({ isOnline: async () => true, scenario: scenario({ network: 'online', labs: 'pending' }) });
    let outcome = 'pending';
    void reasonOf(t(req)).then((r) => (outcome = r));
    await jest.advanceTimersByTimeAsync(60_000);
    expect(outcome).toBe('pending');
  });

  test('AC 4 another path gives 404, which the client maps to server', async () => {
    const t = createFakeTransport({ isOnline: async () => true, latencyMs: 0, scenario: () => null });
    await expect(t({ method: 'GET', url: `${FAKE_BASE_URL}/v2/x` })).resolves.toEqual({ status: 404, body: '' });
    const client = new LabsApiClient(FAKE_BASE_URL, (r) => t({ ...r, url: `${FAKE_BASE_URL}/v2/x` }));
    expect(await reasonOf(client.getReport())).toBe('server');
  });

  test('AC 4 client plus fake transport returns FIXTURE', async () => {
    const t = createFakeTransport({ isOnline: async () => true, latencyMs: 0, scenario: () => null });
    await expect(new LabsApiClient(FAKE_BASE_URL, t).getReport()).resolves.toEqual(FIXTURE);
  });
});

describe('parseLabsReport accepted bodies', () => {
  type Rec = Record<string, unknown>;
  const first = (r: Rec, key: string) => (r[key] as Rec[])[0];
  const at = (value: string) => JSON.stringify(mutated((r) => ((r.nextDraw as Rec).at = value)));
  const rejection = (body: string): unknown => {
    try {
      parseLabsReport(body);
    } catch (e) {
      return e;
    }
    return 'accepted';
  };

  test('unknown keys are dropped at any depth', () => {
    const body = mutated((r) => {
      r.extra = 1;
      (r.profile as Rec).extra = 1;
      first(r, 'areas').extra = 1;
      first(r, 'markers').extra = 1;
      (r.plan as { items: Rec[] }).items[0].extra = 1;
      (r.summary as { coaching: Rec }).coaching.extra = 1;
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(FIXTURE);
  });

  test('empty strings, empty lists, fractions and negatives are accepted', () => {
    const body = mutated((r) => {
      r.tests = [];
      r.markers = [];
      (r.areas as Rec[]).forEach((a) => Object.assign(a, { scores: [], drivers: [], name: '' }));
      (r.panel as Rec).markerCount = -1.5;
      (r.plan as Rec).items = [];
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(body);
  });

  test('empty nested lists are accepted', () => {
    const body = mutated((r) => {
      (r.markers as Rec[]).forEach((m) => (m.areas = []));
      (r.plan as { items: Rec[] }).items.forEach((item) => (item.areas = []));
      (r.plan as Rec).metricLinks = { steps: [], heart: [], sleep: [] };
      (r.summary as Rec).moved = [];
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(body);
  });

  test('a duplicated list entry and an unmatched sinceTestId are accepted', () => {
    const body = mutated((r) => {
      (r.plan as { metricLinks: Rec }).metricLinks.steps = ['heart', 'heart'];
      (r.pace as Rec).sinceTestId = 'no-such-test';
    });
    expect(parseLabsReport(JSON.stringify(body))).toStrictEqual(body);
  });

  test('nextDraw.at 23:59 is accepted', () => {
    expect(parseLabsReport(at('2027-01-12T23:59')).nextDraw.at).toBe('2027-01-12T23:59');
  });

  test.each([
    ['version 2 on a full report', JSON.stringify(mutated((r) => (r.version = 2)))],
    ['a number that overflows to Infinity', JSON.stringify(FIXTURE).replace(/"stepGoal":\d+/, '"stepGoal":1e999')],
    ['missing optimalLow', JSON.stringify(mutated((r) => delete first(r, 'markers').optimalLow))],
    ['a year below 100', JSON.stringify(mutated((r) => (first(r, 'tests').drawnOn = '0099-01-01')))],
    ['hour 24', at('2027-01-12T24:00')],
    ['minute 60', at('2027-01-12T08:60')],
    ['an array as the body', '[]'],
  ])('%s is invalid and carries only the reason', (_, body) => {
    const err = rejection(body);
    expect(err).toStrictEqual(new LabsError('invalid'));
    expect((err as LabsError).cause).toBeUndefined();
  });
});
