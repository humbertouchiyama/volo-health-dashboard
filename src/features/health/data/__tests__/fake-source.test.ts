import type { RepositoryResult, SleepStage, TodaySummary } from '../../types';
import { FakeSource } from '../fake-source';
import { toLocalDate } from '../local-date';

const NOW = new Date(2026, 11, 2, 22, 0);
const COUNTS = [7421, 9810, 12034, 4120, 8265, 10102, 6482];
const BPM = [58, 56, 57, 71, 84, 76, 92, 68, 74, 81, 66, 61];
const ERROR_MESSAGE = 'Something went wrong while reading your data.';

async function readySummary(now: Date = NOW): Promise<TodaySummary> {
  const result = await new FakeSource({ now }).getTodaySummary();
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
  return result.data;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const minutes = (start: string, end: string) => (new Date(end).getTime() - new Date(start).getTime()) / 60000;

function localParts(instant: string | Date) {
  const d = new Date(instant);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
}

function stageMinutes(stages: SleepStage[], kind: SleepStage['kind']) {
  return sum(stages.filter((stage) => stage.kind === kind).map((stage) => minutes(stage.start, stage.end)));
}

test('AC 1 ready returns today and the last seven days of steps', async () => {
  const data = await readySummary();

  expect(data.date).toBe('2026-12-02');
  expect(data.steps).toBe(6482);
  expect(data.stepsWeek).toEqual(
    ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'].map(
      (date, i) => ({ date, count: COUNTS[i] }),
    ),
  );
});

test('AC 2 the week yields the expected totals', async () => {
  const { stepsWeek } = await readySummary();
  const counts = stepsWeek.map((day) => day.count);
  const best = Math.max(...counts);

  expect(sum(counts)).toBe(58234);
  expect(Math.round(sum(counts) / counts.length)).toBe(8319);
  expect(counts.filter((count) => count > 8000)).toHaveLength(4);
  expect(best).toBe(12034);
  expect(stepsWeek.find((day) => day.count === best)?.date).toBe('2026-11-28');
});

test('AC 3 heart rate has twelve samples two hours apart', async () => {
  const { heartRate } = await readySummary();
  const bpm = heartRate.map((sample) => sample.bpm);

  expect(bpm).toEqual(BPM);
  expect(heartRate.map((sample) => localParts(sample.time))).toEqual(BPM.map((_, i) => [2026, 12, 2, i * 2, 0]));
  expect(Math.min(...bpm)).toBe(56);
  expect(Math.round(sum(bpm) / bpm.length)).toBe(70);
  expect(Math.max(...bpm)).toBe(92);
  expect(bpm[bpm.length - 1]).toBe(61);
});

test('AC 4 sleep covers the last night with contiguous stages', async () => {
  const { sleep } = await readySummary();
  if (!sleep) throw new Error('expected a sleep session');

  expect(localParts(sleep.start)).toEqual([2026, 12, 1, 22, 48]);
  expect(localParts(sleep.end)).toEqual([2026, 12, 2, 6, 0]);
  expect(sleep.stages[0].start).toBe(sleep.start);
  expect(sleep.stages[sleep.stages.length - 1].end).toBe(sleep.end);
  sleep.stages.slice(1).forEach((stage, i) => expect(stage.start).toBe(sleep.stages[i].end));
  expect(sleep.stages.map((stage) => [stage.kind, minutes(stage.start, stage.end)])).toEqual([
    ['awake', 10],
    ['light', 50],
    ['deep', 55],
    ['light', 45],
    ['rem', 30],
    ['awake', 10],
    ['light', 60],
    ['deep', 40],
    ['rem', 35],
    ['light', 52],
    ['rem', 30],
    ['awake', 15],
  ]);
  expect(stageMinutes(sleep.stages, 'deep')).toBe(95);
  expect(stageMinutes(sleep.stages, 'light')).toBe(207);
  expect(stageMinutes(sleep.stages, 'rem')).toBe(95);
  expect(stageMinutes(sleep.stages, 'awake')).toBe(35);
});

test.each([
  [0, 30],
  [23, 30],
])('AC 5 at %i:%i samples stay on today and never in the future', async (hour, minute) => {
  const now = new Date(2026, 11, 2, hour, minute);
  const data = await readySummary(now);

  expect(data.date).toBe('2026-12-02');
  expect(data.heartRate).toHaveLength(12);
  for (const sample of data.heartRate) {
    expect(toLocalDate(new Date(sample.time))).toBe('2026-12-02');
    expect(new Date(sample.time).getTime()).toBeLessThanOrEqual(now.getTime());
  }
  expect(localParts(data.sleep!.end)).toEqual([2026, 12, hour < 6 ? 1 : 2, 6, 0]);
});

test('AC 5 sleep that ends exactly now counts as finished', async () => {
  const { sleep } = await readySummary(new Date(2026, 11, 2, 6, 0));

  expect(localParts(sleep!.end)).toEqual([2026, 12, 2, 6, 0]);
});

test('AC 6 results are deterministic and independent', async () => {
  const now = new Date(NOW.getTime());
  const source = new FakeSource({ now });
  const first = await source.getTodaySummary();

  expect(await new FakeSource({ now: NOW }).getTodaySummary()).toEqual(first);

  const expected = structuredClone(first);
  if (first.status !== 'ok') throw new Error('expected ok');
  first.data.stepsWeek[0].count = 0;
  first.data.heartRate.pop();
  first.data.sleep!.stages[0].kind = 'unknown';
  now.setFullYear(2000);

  expect(await source.getTodaySummary()).toEqual(expected);
});

test('AC 6 without now the date follows the system time', async () => {
  jest.useFakeTimers();
  try {
    const source = new FakeSource();

    jest.setSystemTime(new Date(2026, 11, 2, 22, 0));
    expect(await source.getTodaySummary()).toMatchObject({ status: 'ok', data: { date: '2026-12-02' } });

    jest.setSystemTime(new Date(2026, 11, 3, 22, 0));
    expect(await source.getTodaySummary()).toMatchObject({ status: 'ok', data: { date: '2026-12-03' } });
  } finally {
    jest.useRealTimers();
  }
});

test('AC 7 empty and error scenarios', async () => {
  expect(await new FakeSource({ scenario: 'empty', now: NOW }).getTodaySummary()).toStrictEqual({ status: 'empty' });
  await expect(new FakeSource({ scenario: 'error', now: NOW }).getTodaySummary()).rejects.toThrow(
    new Error(ERROR_MESSAGE),
  );
});

test.each(['ready', 'empty', 'error', 'permissionDenied'] as const)(
  'AC 7 requestPermissions resolves true for %s',
  async (scenario) => {
    await expect(new FakeSource({ scenario, now: NOW }).requestPermissions()).resolves.toBe(true);
  },
);

test('AC 8 permission is denied until requested, per instance', async () => {
  const source = new FakeSource({ scenario: 'permissionDenied', now: NOW });

  expect(await source.getTodaySummary()).toStrictEqual({ status: 'permissionDenied' });
  expect(await source.getTodaySummary()).toStrictEqual({ status: 'permissionDenied' });

  await source.requestPermissions();

  expect(await source.getTodaySummary()).toEqual(await new FakeSource({ now: NOW }).getTodaySummary());
  expect(await new FakeSource({ scenario: 'permissionDenied', now: NOW }).getTodaySummary()).toStrictEqual({
    status: 'permissionDenied',
  });
});

test('AC 9 the week is continuous across the November clock change', async () => {
  const data = await readySummary(new Date(2026, 10, 3, 12, 0));

  expect(data.stepsWeek.map((day) => day.date)).toEqual([
    '2026-10-28',
    '2026-10-29',
    '2026-10-30',
    '2026-10-31',
    '2026-11-01',
    '2026-11-02',
    '2026-11-03',
  ]);
  expect(minutes(data.sleep!.start, data.sleep!.end)).toBe(432);
});

test('AC 9 the week is continuous across the March clock change', async () => {
  const data = await readySummary(new Date(2026, 2, 9, 0, 30));

  expect(data.stepsWeek.map((day) => day.date)).toEqual([
    '2026-03-03',
    '2026-03-04',
    '2026-03-05',
    '2026-03-06',
    '2026-03-07',
    '2026-03-08',
    '2026-03-09',
  ]);
});

const reads = {
  getStepsHistory: (source: FakeSource) => source.getStepsHistory(7),
  getHeartRate: (source: FakeSource) => source.getHeartRate('2026-12-02'),
  getSleep: (source: FakeSource) => source.getSleep('2026-12-02'),
};

describe.each(Object.entries(reads))('u5 AC 10 %s follows the scenario', (_name, read) => {
  test('ready is ok', async () => {
    await expect(read(new FakeSource({ now: NOW }))).resolves.toMatchObject({ status: 'ok' });
  });

  test.each(['empty', 'permissionDenied'] as const)('%s returns that status', async (scenario) => {
    await expect(read(new FakeSource({ scenario, now: NOW }))).resolves.toStrictEqual({ status: scenario });
  });

  test('error rejects', async () => {
    await expect(read(new FakeSource({ scenario: 'error', now: NOW }))).rejects.toThrow(ERROR_MESSAGE);
  });

  test('requestPermissions lifts permissionDenied', async () => {
    const source = new FakeSource({ scenario: 'permissionDenied', now: NOW });
    await source.requestPermissions();
    await expect(read(source)).resolves.toEqual(await read(new FakeSource({ now: NOW })));
  });
});

async function data<T>(result: Promise<RepositoryResult<T>>): Promise<T> {
  const value = await result;
  if (value.status !== 'ok') throw new Error(`expected ok, got ${value.status}`);
  return value.data;
}

test('u5 AC 10 steps history matches the summary week, its tail and its repetition', async () => {
  const source = new FakeSource({ now: NOW });
  const { stepsWeek } = await readySummary();

  expect(await data(source.getStepsHistory(7))).toEqual(stepsWeek);

  const three = await data(source.getStepsHistory(3));
  expect(three).toHaveLength(3);
  expect(three).toEqual(stepsWeek.slice(-3));

  const ten = await data(source.getStepsHistory(10));
  expect(ten).toHaveLength(10);
  expect(ten.slice(-7)).toEqual(stepsWeek);
  expect(ten.slice(0, 3)).toEqual([
    { date: '2026-11-23', count: COUNTS[4] },
    { date: '2026-11-24', count: COUNTS[5] },
    { date: '2026-11-25', count: COUNTS[6] },
  ]);
});

test('u5 AC 10 heart rate of today matches the summary, another date is empty', async () => {
  const source = new FakeSource({ now: NOW });

  expect(await data(source.getHeartRate('2026-12-02'))).toEqual((await readySummary()).heartRate);
  expect(await source.getHeartRate('2026-12-01')).toStrictEqual({ status: 'empty' });
});

test.each([
  [22, '2026-12-02', '2026-12-01'],
  [5, '2026-12-01', '2026-11-30'],
])('u5 AC 10 at %i:00 sleep matches the summary for today and its end date %s', async (hour, endDate, other) => {
  const now = new Date(2026, 11, 2, hour, 0);
  const source = new FakeSource({ now });
  const { sleep } = await readySummary(now);

  expect(await data(source.getSleep('2026-12-02'))).toEqual(sleep);
  expect(await data(source.getSleep(endDate))).toEqual(sleep);
  expect(await source.getSleep(other)).toStrictEqual({ status: 'empty' });
});

test.each([0, -1, 1.5, Number.NaN])('u5 days %d rejects', async (days) => {
  await expect(new FakeSource({ now: NOW }).getStepsHistory(days)).rejects.toThrow('whole number of days');
});

test.each(['2026-12-2', '2026-02-30', 'today', '', '2026-12-02T00:00'])('u5 date "%s" rejects', async (date) => {
  const source = new FakeSource({ now: NOW });

  await expect(source.getHeartRate(date)).rejects.toThrow('YYYY-MM-DD');
  await expect(source.getSleep(date)).rejects.toThrow('YYYY-MM-DD');
});
