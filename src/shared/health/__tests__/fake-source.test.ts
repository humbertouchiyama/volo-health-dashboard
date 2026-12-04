import { setActiveScenario, type FakeHealthScenario } from '@/shared/visual/scenario';

import { DESIGN_NOW, FakeSource } from '../fake-source';
import { HealthSourceError } from '../health-repository';
import { weekday } from '../local-date';
import { HEALTH_DATA_TYPES, READ_FAILED, type HealthWeek, type HealthWeekResult, type SleepStage } from '../types';
import { zone2Band } from '../zone2';

afterEach(() => setActiveScenario(null));

const local = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

function weekOf(result: HealthWeekResult): HealthWeek {
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
  return result.data;
}

const withHealth = (health: FakeHealthScenario) => setActiveScenario({ route: null, flags: { network: 'online', health } });

const stageMinutes = (stages: SleepStage[], kind: SleepStage['kind']) =>
  stages
    .filter((stage) => stage.kind === kind)
    .reduce((total, stage) => total + (Date.parse(stage.end) - Date.parse(stage.start)) / 60_000, 0);

const READY_WORKOUTS = [
  {
    id: 'fake-1',
    kind: 'ride',
    title: 'Zone 2 ride',
    date: '2026-12-03',
    start: local(12, 3, 7),
    end: local(12, 3, 7, 45),
    minutes: 45,
    distanceMeters: null,
    avgBpm: 132,
    zone2Minutes: 22,
    exerciseCount: null,
  },
  {
    id: 'fake-2',
    kind: 'strength',
    title: 'Strength, lower body',
    date: '2026-12-01',
    start: local(12, 1, 18),
    end: local(12, 1, 18, 50),
    minutes: 50,
    distanceMeters: null,
    avgBpm: null,
    zone2Minutes: 0,
    exerciseCount: 6,
  },
  {
    id: 'fake-3',
    kind: 'run',
    title: 'Easy run',
    date: '2026-11-29',
    start: local(11, 29, 8),
    end: local(11, 29, 8, 31),
    minutes: 31,
    distanceMeters: 5200,
    avgBpm: 138,
    zone2Minutes: 25,
    exerciseCount: null,
  },
];

describe('AC 13 ready', () => {
  test('the design week at the default clock', async () => {
    const week = weekOf(await new FakeSource().getWeek({ age: 37 }));

    expect(week.today).toBe('2026-12-03');
    expect(week.readAt).toBe(DESIGN_NOW.toISOString());
    expect(week.days.map((d) => weekday(d.date))).toEqual(['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu']);
    expect(week.days.map((d) => d.steps)).toEqual([9810, 12034, 4120, 8265, 10102, 7421, 6482]);
    expect(week.days.map((d) => d.heart?.lowBpm)).toEqual([53, 54, 52, 55, 54, 52, 53]);
    expect(week.days.map((d) => d.heart?.highBpm)).toEqual([148, 162, 118, 141, 155, 139, 134]);
    expect(week.days.map((d) => d.heart?.restingBpm)).toEqual([58, 57, 56, 59, 57, 56, 56]);
    const zone2 = week.days.map((d) => d.zone2Minutes ?? 0);
    expect(zone2).toEqual([33, 0, 40, 0, 0, 0, 22]);
    expect(zone2.reduce((a, b) => a + b, 0)).toBe(95);
    expect(week.vo2Max).toBeNull();
    expect(week.zone2Band).toEqual(zone2Band(37));
    expect(week.workouts).toEqual(READY_WORKOUTS);
  });

  test('sleep 22:48 to 06:00 with the design stage minutes', async () => {
    const { sleep } = weekOf(await new FakeSource().getWeek({ age: 37 }));

    expect(sleep).toMatchObject({ start: local(12, 2, 22, 48), end: local(12, 3, 6), minutes: 432 });
    const stages = sleep?.stages ?? [];
    expect(stages[0].start).toBe(sleep?.start);
    expect(stages[stages.length - 1].end).toBe(sleep?.end);
    expect(['deep', 'rem', 'light', 'awake'].map((kind) => stageMinutes(stages, kind as SleepStage['kind']))).toEqual([
      95, 95, 207, 35,
    ]);
  });

  test('history counts', async () => {
    const source = new FakeSource();
    await expect(source.getHistoryCount('steps')).resolves.toEqual({ status: 'ok', data: 30 });
    await expect(source.getHistoryCount('workouts')).resolves.toEqual({ status: 'ok', data: 11 });
    await expect(source.getHistoryCount('heartRate')).resolves.toEqual({ status: 'ok', data: 30 });
    await expect(source.getHistoryCount('sleep')).resolves.toEqual({ status: 'ok', data: 27 });
    await expect(source.getHistoryCount('vo2Max')).resolves.toEqual({ status: 'empty' });
  });

  test('access is granted for all six types', async () => {
    await expect(new FakeSource().getAccess()).resolves.toEqual({ status: 'granted', types: HEALTH_DATA_TYPES });
  });

  test('a later clock moves the week, numbers unchanged', async () => {
    const week = weekOf(await new FakeSource({ now: new Date(2026, 11, 7, 12) }).getWeek({ age: null }));
    expect(week.days[0].date).toBe('2026-12-01');
    expect(week.today).toBe('2026-12-07');
    expect(week.days.map((d) => d.steps)).toEqual([9810, 12034, 4120, 8265, 10102, 7421, 6482]);
    expect(week.workouts.map((w) => w.date)).toEqual(['2026-12-07', '2026-12-05', '2026-12-03']);
    expect(week.zone2Band).toEqual(zone2Band(40));
  });

  test('before 06:00 the night ends yesterday', async () => {
    const week = weekOf(await new FakeSource({ now: new Date(2026, 11, 3, 5) }).getWeek({ age: 37 }));
    expect(week.sleep?.end).toBe(local(12, 2, 6));
  });
});

describe('AC 14 scenarios', () => {
  test('a scenario set after construction wins; clearing it returns ready', async () => {
    const source = new FakeSource({ scenario: 'ready' });
    withHealth('earlyMorning');

    const early = weekOf(await source.getWeek({ age: 37 }));

    expect(early.days[6]).toMatchObject({ steps: 2140, zone2Minutes: 0 });
    expect(early.workouts.map((w) => w.id)).toEqual(['fake-2', 'fake-3']);
    expect(early.readAt).toBe(local(12, 3, 7, 40));
    expect(early.sleep?.minutes).toBe(432);
    expect(early.days[5].steps).toBe(7421);

    setActiveScenario(null);
    const ready = weekOf(await source.getWeek({ age: 37 }));
    expect(ready.days[6].steps).toBe(6482);
    expect(ready.workouts).toHaveLength(3);
  });

  test('the constructor scenario applies without a flag', async () => {
    await expect(new FakeSource({ scenario: 'empty' }).getWeek({ age: 37 })).resolves.toMatchObject({ status: 'empty' });
  });

  test('a scenario without a health flag keeps the constructor one', async () => {
    setActiveScenario({ route: null, flags: { network: 'online' } });
    await expect(new FakeSource({ scenario: 'empty' }).getWeek({ age: 37 })).resolves.toMatchObject({ status: 'empty' });
  });

  test('permissionDenied until requestAccess', async () => {
    const source = new FakeSource({ scenario: 'permissionDenied' });

    await expect(source.getAccess()).resolves.toEqual({ status: 'denied' });
    await expect(source.getWeek({ age: 37 })).resolves.toEqual({ status: 'permissionDenied' });
    await expect(source.getHistoryCount('steps')).resolves.toEqual({ status: 'permissionDenied' });

    await expect(source.requestAccess()).resolves.toEqual({ status: 'granted', types: HEALTH_DATA_TYPES });
    await expect(source.getAccess()).resolves.toEqual({ status: 'granted', types: HEALTH_DATA_TYPES });
    await expect(source.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'ok' });
  });

  test.each(['notInstalled', 'updateRequired'] as const)('%s: access returns it, reads reject', async (scenario) => {
    withHealth(scenario);
    const source = new FakeSource();

    await expect(source.getAccess()).resolves.toEqual({ status: scenario });
    await expect(source.requestAccess()).resolves.toEqual({ status: scenario });
    for (const call of [() => source.getWeek({ age: 37 }), () => source.getHistoryCount('sleep'), () => source.openSettings()]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HealthSourceError);
      expect(error).toMatchObject({ reason: scenario });
    }
  });

  test('empty gives the AC 9 week', async () => {
    withHealth('empty');
    const source = new FakeSource();

    await expect(source.getWeek({ age: 37 })).resolves.toEqual({
      status: 'empty',
      data: {
        today: '2026-12-03',
        readAt: DESIGN_NOW.toISOString(),
        days: ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map(
          (date) => ({ date, steps: null, zone2Minutes: null, heart: null }),
        ),
        sleep: null,
        workouts: [],
        vo2Max: null,
        zone2Band: zone2Band(37),
      },
    });
    await expect(source.getHistoryCount('steps')).resolves.toEqual({ status: 'empty' });
  });

  test('error rejects reads with the fixed message', async () => {
    withHealth('error');
    const source = new FakeSource();
    await expect(source.getWeek({ age: 37 })).rejects.toThrow(new Error(READ_FAILED));
    await expect(source.getHistoryCount('steps')).rejects.toThrow(new Error(READ_FAILED));
    await expect(source.getAccess()).resolves.toMatchObject({ status: 'granted' });
  });

  test('openSettings resolves when available', async () => {
    await expect(new FakeSource().openSettings()).resolves.toBeUndefined();
  });
});

describe('AC 15 getLastDataDate', () => {
  test('is the design date only while access is denied and not requested', async () => {
    expect(new FakeSource().getLastDataDate()).toBeNull();
    withHealth('notInstalled');
    expect(new FakeSource().getLastDataDate()).toBeNull();
    withHealth('permissionDenied');
    const source = new FakeSource();
    expect(source.getLastDataDate()).toBe('2026-11-26');
    await source.requestAccess();
    expect(source.getLastDataDate()).toBeNull();
  });
});

describe('importing scenario (u7)', () => {
  test('is ready except heart rate and sleep counts never settle', async () => {
    withHealth('importing');
    const source = new FakeSource();
    await expect(source.getAccess()).resolves.toMatchObject({ status: 'granted' });
    await expect(source.getHistoryCount('steps')).resolves.toEqual({ status: 'ok', data: 30 });
    await expect(source.getHistoryCount('workouts')).resolves.toEqual({ status: 'ok', data: 11 });
    await expect(source.getWeek({ age: 37 })).resolves.toMatchObject({ status: 'ok' });

    const settled = jest.fn();
    for (const type of ['heartRate', 'sleep'] as const) void source.getHistoryCount(type).then(settled, settled);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).not.toHaveBeenCalled();
  });
});
