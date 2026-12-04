import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useHealthAccess } from '@/shared/health-blocked/use-health-access';
import type { HealthRepository } from '@/shared/health/health-repository';
import { useHealthRepository } from '@/shared/health/repository-context';
import type { HistoryType } from '@/shared/health/types';
import { useActiveScenario } from '@/shared/visual/scenario';

export type ConnectPhase = 'idle' | 'requesting' | 'failed';
export type ImportRow = { id: HistoryType; label: string } & (
  | { status: 'queued' }
  | { status: 'reading' }
  | { status: 'found'; summary: string }
  | { status: 'missing'; summary: 'NO DATA' | 'NOT SHARED' | 'NOT READ' }
);

export function useConnect(): { os: string; phase: ConnectPhase; connect(): void; skip(): void } {
  const repository = useHealthRepository();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ platform?: string }>();
  const os: string = __DEV__ && params.platform === 'ios' ? 'ios' : Platform.OS;
  const [phase, setPhase] = useState<ConnectPhase>('idle');
  const requesting = useRef(false);
  const exit = useExit();

  const request = async () => {
    if (requesting.current) return;
    requesting.current = true;
    setPhase('requesting');
    let granted: boolean;
    try {
      granted = (await repository.requestAccess()).status === 'granted';
    } catch {
      requesting.current = false;
      setPhase('failed');
      return;
    }
    void queryClient.resetQueries({ queryKey: ['health'] });
    exit(() => (granted ? router.replace('/importing') : router.dismissTo('/activity')));
  };

  return { os, phase, connect: () => void request(), skip: () => exit(() => router.dismissTo('/activity')) };
}

const IMPORTS: { id: HistoryType; label: string }[] = [
  { id: 'steps', label: 'Steps' },
  { id: 'workouts', label: 'Workouts' },
  { id: 'heartRate', label: 'Heart rate' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'vo2Max', label: 'VO₂ max' },
];
const READERS = 2;
const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 'S'}`;
const FOUND: Record<HistoryType, (count: number) => string> = {
  steps: (count) => plural(count, 'DAY'),
  workouts: (count) => plural(count, 'SESSION'),
  heartRate: (count) => plural(count, 'DAY'),
  sleep: (count) => plural(count, 'NIGHT'),
  vo2Max: () => '1 VALUE',
};

export function useImport(): { rows: ImportRow[]; leave(to: '/' | '/activity'): void } {
  const repository = useHealthRepository();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<ImportRow[]>(() => IMPORTS.map((item) => ({ ...item, status: 'queued' })));
  const started = useRef(false);
  const exit = useExit();
  const leave = useCallback((to: '/' | '/activity') => exit(() => router.dismissTo(to)), [exit]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const show = (next: ImportRow) => setRows((all) => all.map((row) => (row.id === next.id ? next : row)));
    // Reads keep running after the user leaves; only the navigation is dropped.
    void importHistory(repository, show).then((imported) => {
      if (!imported) return leave('/activity');
      void queryClient.resetQueries({ queryKey: ['health'] });
      leave('/');
    });
  }, [repository, queryClient, leave]);

  return { rows, leave };
}

// False: no access, nothing was read.
async function importHistory(repository: HealthRepository, show: (row: ImportRow) => void): Promise<boolean> {
  const access = await repository.getAccess().catch(() => null);
  if (access?.status !== 'granted') return false;
  let next = 0;
  const reader = async () => {
    while (next < IMPORTS.length) {
      const item = IMPORTS[next++];
      show({ ...item, status: 'reading' });
      show(await readRow(repository, item));
    }
  };
  await Promise.all(Array.from({ length: READERS }, reader));
  return true;
}

async function readRow(repository: HealthRepository, item: (typeof IMPORTS)[number]): Promise<ImportRow> {
  try {
    const result = await repository.getHistoryCount(item.id);
    if (result.status === 'ok') return { ...item, status: 'found', summary: FOUND[item.id](result.data) };
    return { ...item, status: 'missing', summary: result.status === 'empty' ? 'NO DATA' : 'NOT SHARED' };
  } catch {
    return { ...item, status: 'missing', summary: 'NOT READ' };
  }
}

// One way out per screen: a late answer never navigates after the user left (AC 8).
function useExit(): (navigate: () => void) => void {
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  return useCallback((navigate: () => void) => {
    if (left.current) return;
    left.current = true;
    navigate();
  }, []);
}

let launchDecided = false; // once per process, memory only

export function resetLaunchGate(): void {
  launchDecided = false;
}

// Opens Connect when the app starts on Today without access (AC 13).
export function LaunchGate(): null {
  const pathname = usePathname();
  const [firstPath] = useState(pathname);
  const scenario = useActiveScenario();
  const watching = firstPath === '/' && scenario === null;
  const access = useHealthAccess({ enabled: watching });

  useEffect(() => {
    if (launchDecided || scenario !== null) return;
    if (watching && access.status === 'checking') return;
    launchDecided = true;
    if (watching && pathname === '/' && access.status === 'blocked' && access.kind !== 'unsupported') {
      router.replace('/connect');
    }
  }, [access, pathname, scenario, watching]);

  return null;
}
