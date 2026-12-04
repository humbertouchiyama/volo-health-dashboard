import type { Href } from 'expo-router';
import { useSyncExternalStore } from 'react';

// Fakes read these per call; u4/u6 add keys (spec 01 D-4).
export type FakeHealthScenario =
  | 'ready'
  | 'earlyMorning'
  | 'empty'
  | 'permissionDenied'
  | 'notInstalled'
  | 'updateRequired'
  | 'error';
export type ScenarioFlags = { network: 'online' | 'offline'; health?: FakeHealthScenario; labs?: 'live' | 'pending' | 'seeded' };
export type Scenario = { route: Href | null; flags: ScenarioFlags };

export const scenarios: Record<string, Scenario> = {
  smoke: { route: null, flags: { network: 'online' } },
  'shell-today': { route: '/', flags: { network: 'online' } },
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
