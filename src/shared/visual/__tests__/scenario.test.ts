import { act, renderHook } from '@testing-library/react-native';

import { FakeSource } from '@/shared/health/fake-source';

import {
  getActiveScenario,
  resolveScenario,
  scenarios,
  setActiveScenario,
  useActiveScenario,
} from '../scenario';

afterEach(() => setActiveScenario(null));

test('AC 3 resolveScenario returns the smoke scenario in dev', () => {
  expect(resolveScenario('smoke', true)).toBe(scenarios.smoke);
  expect(scenarios.smoke.route).toBeNull();
  expect(scenarios.smoke.flags.network).toBe('online');
});

test('AC 3 AC 5 resolveScenario returns null for unknown, missing or release', () => {
  expect(resolveScenario('nope', true)).toBeNull();
  expect(resolveScenario('toString', true)).toBeNull();
  expect(resolveScenario(undefined, true)).toBeNull();
  expect(resolveScenario('smoke', false)).toBeNull();
});

test('AC 4 set and get round-trip, null clears', () => {
  setActiveScenario(scenarios.smoke);
  expect(getActiveScenario()).toBe(scenarios.smoke);
  setActiveScenario(null);
  expect(getActiveScenario()).toBeNull();
});

test('u4 a health flag round-trips', () => {
  const scenario = { route: null, flags: { network: 'online', health: 'earlyMorning' } } as const;
  setActiveScenario(scenario);
  expect(getActiveScenario()?.flags.health).toBe('earlyMorning');
});

test('AC 4 useActiveScenario re-renders on change', async () => {
  const { result } = await renderHook(() => useActiveScenario());
  expect(result.current).toBeNull();

  await act(async () => setActiveScenario(scenarios.smoke));

  expect(result.current).toBe(scenarios.smoke);
});

test('AC 4 a silent set notifies no one', async () => {
  const listener = jest.fn();
  const { result } = await renderHook(() => {
    listener();
    return useActiveScenario();
  });
  listener.mockClear();

  await act(async () => setActiveScenario(scenarios.smoke, { silent: true }));
  expect(getActiveScenario()).toBe(scenarios.smoke);
  expect(listener).not.toHaveBeenCalled();
  expect(result.current).toBeNull();

  await act(async () => setActiveScenario(scenarios.smoke));
  expect(listener).toHaveBeenCalled();
  expect(result.current).toBe(scenarios.smoke);
});

test('u7 AC 14 the five connect and blocked states exist, online', () => {
  const online = { network: 'online' } as const;
  expect(scenarios['connect-android']).toEqual({ route: '/connect', flags: online });
  expect(scenarios['connect-ios']).toEqual({ route: { pathname: '/connect', params: { platform: 'ios' } }, flags: online });
  expect(scenarios['connect-import']).toEqual({ route: '/importing', flags: { ...online, health: 'importing' } });
  expect(scenarios['activity-denied']).toEqual({ route: '/activity', flags: { ...online, health: 'permissionDenied' } });
  expect(scenarios['activity-nohc']).toEqual({ route: '/activity', flags: { ...online, health: 'notInstalled' } });
});

test('u8 AC 14 five connect step states', () => {
  const online = { network: 'online' };
  expect(scenarios['connect-choose']).toEqual({ route: { pathname: '/connect', params: { step: 'choose' } }, flags: online });
  expect(scenarios['connect-ios-choose']).toEqual({ route: { pathname: '/connect', params: { platform: 'ios', step: 'choose' } }, flags: online });
  expect(scenarios['connect-declined']).toEqual({ route: { pathname: '/connect', params: { step: 'declined' } }, flags: online });
  expect(scenarios['connect-ios-declined']).toEqual({ route: { pathname: '/connect', params: { platform: 'ios', step: 'declined' } }, flags: online });
});

test('u9 AC 14 the Scores and Area states resolve with the Today flags', () => {
  const { flags } = scenarios.today;
  expect(resolveScenario('scores', true)).toEqual({ route: '/scores', flags });
  expect(resolveScenario('area', true)).toEqual({ route: '/area/liver', flags });
});

test('u10 the VOLO Age state resolves with the Today flags', () => {
  expect(resolveScenario('bio-age', true)).toEqual({ route: '/age', flags: scenarios.today.flags });
});

test('u11 AC 17 the Activity state is the ready fake on the design clock', async () => {
  const scenario = resolveScenario('activity', true);
  expect(scenario).toEqual({ route: '/activity', flags: scenarios.today.flags });
  setActiveScenario(scenario);

  const week = await new FakeSource().getWeek({ age: 37 });

  expect(week).toMatchObject({ status: 'ok', data: { today: '2026-12-03' } });
});

test('u12 AC 15 the Labs state resolves online', () => {
  expect(resolveScenario('labs', true)).toEqual({ route: '/labs', flags: { network: 'online' } });
});

test('u9 AC 12 the Done states, and the iOS import on the long history', () => {
  expect(resolveScenario('connect-done', true)).toEqual({ route: '/connected', flags: { network: 'online' } });
  expect(resolveScenario('connect-done-ios', true)).toEqual({
    route: { pathname: '/connected', params: { platform: 'ios' } },
    flags: { network: 'online', history: 'long' },
  });
  expect(resolveScenario('connect-ios-import', true)).toEqual({
    route: { pathname: '/importing', params: { platform: 'ios' } },
    flags: { network: 'online', health: 'importing', history: 'long' },
  });
});

test('u10 AC 11 the partial and iOS no-data states resolve to Activity', () => {
  const online = { network: 'online' };
  const route = { pathname: '/activity', params: { platform: 'ios' } };
  expect(resolveScenario('activity-no-sleep', true)).toEqual({ route: '/activity', flags: { ...online, health: 'noSleep' } });
  expect(resolveScenario('activity-no-sleep-ios', true)).toEqual({ route, flags: { ...online, health: 'noSleep' } });
  expect(resolveScenario('activity-ios-nodata', true)).toEqual({ route, flags: { ...online, health: 'empty' } });
});

test('u11 the Manage states', () => {
  expect(resolveScenario('manage-android', true)).toEqual({ route: '/activity', flags: { network: 'online' } });
  expect(resolveScenario('manage-ios', true)).toEqual({
    route: { pathname: '/manage', params: { platform: 'ios' } },
    flags: { network: 'online' },
  });
});

test('u5 AC 10 the panel and focused Labs states, each with a flow', () => {
  const flags = { network: 'online' };
  expect(resolveScenario('area-marker', true)).toEqual({ route: '/area/lung', flags });
  expect(resolveScenario('area-marker-out', true)).toEqual({ route: '/area/heart', flags });
  expect(resolveScenario('labs-focus', true)).toEqual({
    route: { pathname: '/labs-focus', params: { marker: 'hemoglobin', from: 'lung' } },
    flags,
  });
  const fs = jest.requireActual('fs'); // no node types in tsconfig
  const flow = (state: string) => `${process.cwd()}/.maestro/visual/${state}.yaml`;
  for (const state of ['area-marker', 'area-marker-out', 'labs-focus']) expect(fs.existsSync(flow(state))).toBe(true);
  expect(fs.readFileSync(flow('area-marker'), 'utf8')).toMatch(/tapOn: "Hemoglobin, \.\*"/);
  expect(fs.readFileSync(flow('area-marker-out'), 'utf8')).toMatch(/tapOn: "ApoB, \.\*"/);
});

test('plan-success-motion AC 9 the goal state resolves to Activity with its flow', () => {
  expect(resolveScenario('activity-goal', true)).toEqual({ route: '/activity', flags: { network: 'online', health: 'goalMet' } });
  const fs = jest.requireActual('fs'); // no node types in tsconfig
  expect(fs.existsSync(`${process.cwd()}/.maestro/visual/activity-goal.yaml`)).toBe(true);
});
