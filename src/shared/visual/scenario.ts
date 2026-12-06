import type { Href } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { labsFocusHref } from '@/shared/labs/marker-view';

// Fakes read these per call; u4/u6 add keys (spec 01 D-4).
export type FakeHealthScenario =
  | 'ready'
  | 'earlyMorning'
  | 'empty'
  | 'noSleep'
  | 'permissionDenied'
  | 'notInstalled'
  | 'updateRequired'
  | 'error'
  | 'importing'
  | 'goalMet';
export type ScenarioFlags = {
  network: 'online' | 'offline';
  health?: FakeHealthScenario;
  labs?: 'live' | 'pending' | 'seeded';
  history?: 'long';
};
export type Scenario = { route: Href | null; flags: ScenarioFlags };

export const scenarios: Record<string, Scenario> = {
  smoke: { route: null, flags: { network: 'online' } },
  'shell-today': { route: '/', flags: { network: 'online' } },
  today: { route: '/', flags: { network: 'online' } },
  scores: { route: '/scores', flags: { network: 'online' } },
  area: { route: '/area/liver', flags: { network: 'online' } },
  'area-marker': { route: '/area/lung', flags: { network: 'online' } }, // the flow taps a driver
  'area-marker-out': { route: '/area/heart', flags: { network: 'online' } }, // the flow taps a driver
  'labs-focus': { route: labsFocusHref('hemoglobin', 'lung'), flags: { network: 'online' } },
  'bio-age': { route: '/age', flags: { network: 'online' } },
  'today-loading': { route: '/', flags: { network: 'online', labs: 'pending' } },
  'today-offline': { route: '/', flags: { network: 'offline', labs: 'seeded', health: 'earlyMorning' } },
  'connect-android': { route: '/connect', flags: { network: 'online' } },
  'connect-ios': { route: { pathname: '/connect', params: { platform: 'ios' } }, flags: { network: 'online' } },
  'connect-import': { route: '/importing', flags: { network: 'online', health: 'importing' } },
  'connect-choose': { route: { pathname: '/connect', params: { step: 'choose' } }, flags: { network: 'online' } },
  'connect-ios-choose': { route: { pathname: '/connect', params: { platform: 'ios', step: 'choose' } }, flags: { network: 'online' } },
  'connect-declined': { route: { pathname: '/connect', params: { step: 'declined' } }, flags: { network: 'online' } },
  'connect-ios-declined': { route: { pathname: '/connect', params: { platform: 'ios', step: 'declined' } }, flags: { network: 'online' } },
  'connect-ios-import': { route: { pathname: '/importing', params: { platform: 'ios' } }, flags: { network: 'online', health: 'importing', history: 'long' } },
  'connect-done': { route: '/connected', flags: { network: 'online' } },
  'connect-done-ios': { route: { pathname: '/connected', params: { platform: 'ios' } }, flags: { network: 'online', history: 'long' } },
  activity: { route: '/activity', flags: { network: 'online' } },
  'activity-goal': { route: '/activity', flags: { network: 'online', health: 'goalMet' } },
  'activity-denied': { route: '/activity', flags: { network: 'online', health: 'permissionDenied' } },
  'activity-nohc': { route: '/activity', flags: { network: 'online', health: 'notInstalled' } },
  'activity-no-sleep': { route: '/activity', flags: { network: 'online', health: 'noSleep' } },
  'activity-no-sleep-ios': { route: { pathname: '/activity', params: { platform: 'ios' } }, flags: { network: 'online', health: 'noSleep' } },
  'activity-ios-nodata': { route: { pathname: '/activity', params: { platform: 'ios' } }, flags: { network: 'online', health: 'empty' } },
  labs: { route: '/labs', flags: { network: 'online' } },
  'manage-android': { route: '/activity', flags: { network: 'online' } }, // the flow taps the source line
  'manage-ios': { route: { pathname: '/manage', params: { platform: 'ios' } }, flags: { network: 'online' } },
};

let active: Scenario | null = null;
const listeners = new Set<() => void>();

export function resolveScenario(state: string | undefined, dev: boolean = __DEV__): Scenario | null {
  if (!dev || state === undefined || !Object.hasOwn(scenarios, state)) return null;
  return scenarios[state];
}

export function setActiveScenario(s: Scenario | null, opts?: { silent?: boolean }): void {
  active = s;
  if (opts?.silent) return;
  listeners.forEach((listener) => listener());
}

export function getActiveScenario(): Scenario | null {
  return active;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useActiveScenario(): Scenario | null {
  return useSyncExternalStore(subscribe, getActiveScenario);
}
