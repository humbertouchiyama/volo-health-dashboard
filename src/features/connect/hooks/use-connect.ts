import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useHealthAccess } from '@/shared/health-blocked/use-health-access';
import type { HealthRepository } from '@/shared/health/health-repository';
import { useHealthRepository } from '@/shared/health/repository-context';
import { HEALTH_DATA_TYPES, type HealthAccess, type HealthDataType, type HistoryType } from '@/shared/health/types';
import { useActiveScenario } from '@/shared/visual/scenario';

export type ConnectTypeId = 'steps' | 'workouts' | 'heartRate' | 'restingHeartRate' | 'sleep' | 'vo2Max';
export type ConnectType = { id: ConnectTypeId; label: string; use: string; reads: HealthDataType[] };
export type ConnectStep = 'intro' | 'choose' | 'declined';
export type ConnectPhase = 'idle' | 'requesting';
export type ImportRow = { id: HistoryType; label: string } & (
  | { status: 'queued' }
  | { status: 'reading' }
  | { status: 'found'; summary: string }
  | { status: 'missing'; summary: 'NO DATA' | 'NOT SHARED' | 'NOT READ' }
);

// The Choose data rows, in artboard order (u8 spec "The change").
export const CONNECT_TYPES: ConnectType[] = [
  { id: 'steps', label: 'Steps', use: 'ACTIVITY · DAILY GOAL', reads: ['steps'] },
  { id: 'workouts', label: 'Workouts', use: 'WEEKLY PLAN · LIVER · METABOLIC', reads: ['workouts', 'distance'] },
  { id: 'heartRate', label: 'Heart rate', use: 'HEART · LUNG TRENDS', reads: ['heartRate'] },
  { id: 'restingHeartRate', label: 'Resting heart rate', use: 'HEART TREND', reads: ['restingHeartRate'] },
  { id: 'sleep', label: 'Sleep', use: 'BRAIN · RECOVERY', reads: ['sleep'] },
  { id: 'vo2Max', label: 'VO₂ max', use: 'HEART · LONGEVITY', reads: ['vo2Max'] },
];

// Dev renders may force iOS copy; a release build never does (u8 AC 13).
function useOs(): string {
  const params = useLocalSearchParams<{ platform?: string }>();
  return __DEV__ && params.platform === 'ios' ? 'ios' : Platform.OS;
}

function useInitialStep(): ConnectStep {
  const params = useLocalSearchParams<{ step?: string }>();
  return __DEV__ && (params.step === 'choose' || params.step === 'declined') ? params.step : 'intro';
}

export function useConnect(): {
  os: string;
  step: ConnectStep;
  phase: ConnectPhase;
  selected: ReadonlySet<ConnectTypeId>;
  choose(): void;
  toggle(id: ConnectTypeId): void;
  connect(): void;
  retry(): void;
  openSettings(): void;
  continueWithout(): void;
  skip(): void;
} {
  const repository = useHealthRepository();
  const queryClient = useQueryClient();
  const os = useOs();
  const initialStep = useInitialStep();
  const [step, setStep] = useState<ConnectStep>(initialStep);
  const [selected, setSelected] = useState<ReadonlySet<ConnectTypeId>>(() => new Set(CONNECT_TYPES.map((type) => type.id)));
  const [phase, setPhase] = useState<ConnectPhase>('idle');
  const requesting = useRef(false);
  const { exit, hasLeft } = useExit();

  const request = async () => {
    if (requesting.current) return;
    const types =
      os === 'ios'
        ? [...HEALTH_DATA_TYPES]
        : HEALTH_DATA_TYPES.filter((type) => CONNECT_TYPES.some((row) => selected.has(row.id) && row.reads.includes(type)));
    if (types.length === 0) return;
    requesting.current = true;
    setPhase('requesting');
    let access: HealthAccess | null;
    try {
      access = await repository.requestAccess(types);
    } catch {
      access = null;
    }
    void queryClient.resetQueries({ queryKey: ['health'] });
    requesting.current = false;
    if (hasLeft()) return;
    setPhase('idle');
    if (access?.status === 'granted') exit(() => router.replace('/importing'));
    else if (access === null || access.status === 'denied') setStep('declined');
    else exit(() => router.dismissTo('/activity'));
  };

  const toggle = (id: ConnectTypeId) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return {
    os,
    step,
    phase,
    selected,
    choose: () => setStep('choose'),
    toggle,
    connect: () => void request(),
    retry: () => setStep('choose'),
    openSettings: () => void repository.openSettings().catch(() => {}),
    continueWithout: () => exit(() => router.dismissTo('/')),
    skip: () => exit(() => router.dismissTo('/activity')),
  };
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

export function useImport(): { os: string; rows: ImportRow[]; leave(to: '/' | '/activity'): void } {
  const repository = useHealthRepository();
  const os = useOs();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<ImportRow[]>(() => IMPORTS.map((item) => ({ ...item, status: 'queued' })));
  const started = useRef(false);
  const { exit } = useExit();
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

  return { os, rows, leave };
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
function useExit(): { exit(navigate: () => void): void; hasLeft(): boolean } {
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const exit = useCallback((navigate: () => void) => {
    if (left.current) return;
    left.current = true;
    navigate();
  }, []);
  const hasLeft = useCallback(() => left.current, []);
  return { exit, hasLeft };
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
