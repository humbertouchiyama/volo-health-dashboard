import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useHealthAccess } from '@/shared/health-blocked/use-health-access';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { monthName } from '@/shared/health/local-date';
import { useHealthRepository } from '@/shared/health/repository-context';
import {
  HEALTH_DATA_TYPES,
  type HealthAccess,
  type HealthDataType,
  type HistoryType,
  type PastData,
  type RepositoryResult,
} from '@/shared/health/types';
import { LABS_QUERY_KEY, useLabsRepository } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import type { LabsReport } from '@/shared/labs/types';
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
function useForcedIos(): boolean {
  const params = useLocalSearchParams<{ platform?: string }>();
  return __DEV__ && params.platform === 'ios';
}

function useOs(): string {
  return useForcedIos() ? 'ios' : Platform.OS;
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

  // Access may be turned on in Health Connect while Declined is up.
  const watching = os === 'android' && step === 'declined';
  useEffect(() => {
    if (!watching) return;
    let current = true;
    const recheck = async () => {
      const access = await repository.getAccess().catch(() => null);
      if (access?.status !== 'granted') return;
      void queryClient.resetQueries({ queryKey: ['health'] });
      if (current) exit(() => router.replace('/importing'));
    };
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void recheck();
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, [watching, repository, queryClient, exit]);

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

// Counts go back to the first blood test on iOS, and on Android once past data was asked (u9 Q6).
const countsFromFirstTest = (os: string, pastData: PastData) => os === 'ios' || pastData === 'requested';
const firstTestDate = (report: LabsReport | undefined) => report?.tests[0]?.drawnOn;
const readCount = (repository: HealthRepository, type: HistoryType, since: string | undefined) =>
  repository.getHistoryCount(type, since ? { since } : undefined);

const reportQuery = (labs: LabsRepository) => ({ queryKey: LABS_QUERY_KEY, queryFn: () => labs.getReport(), retry: false }) as const;

export function useImport(): { os: string; rows: ImportRow[]; leave(to: '/' | '/activity'): void } {
  const repository = useHealthRepository();
  const labs = useLabsRepository();
  const os = useOs();
  const forcedIos = useForcedIos();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<ImportRow[]>(() => IMPORTS.map((item) => ({ ...item, status: 'queued' })));
  const started = useRef(false);
  const { exit } = useExit();
  const leave = useCallback((to: '/' | '/activity') => exit(() => router.dismissTo(to)), [exit]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const show = (next: ImportRow) => setRows((all) => all.map((row) => (row.id === next.id ? next : row)));
    const sinceFor = async (pastData: PastData) => {
      if (!countsFromFirstTest(os, pastData)) return undefined;
      const snapshot = await queryClient.fetchQuery(reportQuery(labs)).catch(() => undefined);
      return firstTestDate(snapshot?.report);
    };
    // Reads keep running after the user leaves; only the navigation is dropped.
    void importHistory(repository, sinceFor, show).then((imported) => {
      if (!imported) return leave('/activity');
      void queryClient.resetQueries({ queryKey: ['health'] });
      exit(() => router.replace(forcedIos ? { pathname: '/connected', params: { platform: 'ios' } } : '/connected'));
    });
  }, [repository, labs, os, forcedIos, queryClient, exit, leave]);

  return { os, rows, leave };
}

// False: no access, nothing was read.
async function importHistory(
  repository: HealthRepository,
  sinceFor: (pastData: PastData) => Promise<string | undefined>,
  show: (row: ImportRow) => void,
): Promise<boolean> {
  const access = await repository.getAccess().catch(() => null);
  if (access?.status !== 'granted') return false;
  const since = await sinceFor(access.pastData);
  let next = 0;
  const reader = async () => {
    while (next < IMPORTS.length) {
      const item = IMPORTS[next++];
      show({ ...item, status: 'reading' });
      show(await readRow(repository, item, since));
    }
  };
  await Promise.all(Array.from({ length: READERS }, reader));
  return true;
}

async function readRow(repository: HealthRepository, item: (typeof IMPORTS)[number], since: string | undefined): Promise<ImportRow> {
  try {
    const result = await readCount(repository, item.id, since);
    if (result.status === 'ok') return { ...item, status: 'found', summary: FOUND[item.id](result.data) };
    return { ...item, status: 'missing', summary: result.status === 'empty' ? 'NO DATA' : 'NOT SHARED' };
  } catch {
    return { ...item, status: 'missing', summary: 'NOT READ' };
  }
}

type DoneType = Exclude<HistoryType, 'vo2Max'>;
export type DoneTile = { id: DoneType; label: string } & (
  | { status: 'reading' }
  | { status: 'found'; value: number; unit: string | null }
  | { status: 'missing'; text: 'No data' | 'Not shared' | 'Not read' }
);
export type PastCard = 'hidden' | 'offered' | 'requesting' | 'failed';
export type DoneState =
  | { status: 'checking' }
  | {
      status: 'ready';
      os: string;
      tiles: DoneTile[];
      past: PastCard;
      pastMonth: string | null;
      insight: string;
      allowPastData(): void;
      finish(): void;
    };

const DONE_TILES: { id: DoneType; label: string; unit: string | null }[] = [
  { id: 'steps', label: 'STEPS', unit: 'day' },
  { id: 'workouts', label: 'WORKOUTS', unit: null },
  { id: 'heartRate', label: 'HEART RATE', unit: 'day' },
  { id: 'sleep', label: 'SLEEP', unit: 'night' },
];
const DONE_ACCESS_KEY = ['health', 'doneAccess'] as const;
const INSIGHT_LATER = 'Your first insight arrives after a week of data.';
const INSIGHT_OR_PAST = 'Your first insight arrives after a week of data, or right away if you allow past data.';

function doneTile(
  { id, label, unit }: (typeof DONE_TILES)[number],
  query: { data?: RepositoryResult<number>; isError: boolean } | null,
): DoneTile {
  const result = query?.data;
  if (result?.status === 'ok') {
    return { id, label, status: 'found', value: result.data, unit: unit && (result.data === 1 ? unit : `${unit}s`) };
  }
  if (result) return { id, label, status: 'missing', text: result.status === 'empty' ? 'No data' : 'Not shared' };
  return query?.isError ? { id, label, status: 'missing', text: 'Not read' } : { id, label, status: 'reading' };
}

export function useDone(): DoneState {
  const repository = useHealthRepository();
  const labsRepository = useLabsRepository();
  const queryClient = useQueryClient();
  const os = useOs();
  const { exit } = useExit();
  const check = useQuery({ queryKey: DONE_ACCESS_KEY, queryFn: () => repository.getAccess(), retry: false, gcTime: 0 });
  const access = check.data?.status === 'granted' ? check.data : null;
  const blocked = check.data ? check.data.status !== 'granted' : check.isError; // a failed re-read keeps the screen
  const labs = useQuery({ ...reportQuery(labsRepository), enabled: access !== null });
  const report = labs.data?.report;
  const fromFirstTest = access !== null && countsFromFirstTest(os, access.pastData);
  const since = fromFirstTest ? firstTestDate(report) : undefined;
  const counting = access !== null && !(fromFirstTest && labs.isPending);
  const counts = useQueries({
    queries: DONE_TILES.map(({ id }) => ({
      queryKey: ['health', 'historyCount', id, since ?? null],
      queryFn: () => readCount(repository, id, since),
      enabled: counting,
      retry: false,
    })),
  });
  const [ask, setAsk] = useState<'offered' | 'requesting' | 'failed'>('offered');
  const asking = useRef(false);

  useEffect(() => {
    if (blocked) exit(() => router.dismissTo('/activity'));
  }, [blocked, exit]);

  const allowPastData = async () => {
    if (asking.current) return;
    asking.current = true;
    setAsk('requesting');
    try {
      queryClient.setQueryData(DONE_ACCESS_KEY, await repository.requestPastData());
      void queryClient.invalidateQueries({ queryKey: ['health'] });
      setAsk('offered');
    } catch {
      setAsk('failed');
    }
    asking.current = false;
  };

  if (!access) return { status: 'checking' };
  const past: PastCard = os !== 'ios' && access.pastData === 'offered' ? ask : 'hidden';
  const demo = repository instanceof FakeSource;
  const date = firstTestDate(report);
  return {
    status: 'ready',
    os,
    tiles: DONE_TILES.map((item, index) => doneTile(item, counting ? counts[index] : null)),
    past,
    pastMonth: date ? monthName(date) : null,
    insight: demo && report && fromFirstTest ? report.summary.firstInsight : past === 'hidden' ? INSIGHT_LATER : INSIGHT_OR_PAST,
    allowPastData: () => void allowPastData(),
    finish: () => exit(() => router.dismissTo('/')),
  };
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

// Opens Connect when the app starts on Today without access, unless the user disconnected (AC 13, u11 AC 17).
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
    if (watching && pathname === '/' && access.status === 'blocked' && access.kind !== 'unsupported' && !access.stopped) {
      router.replace('/connect');
    }
  }, [access, pathname, scenario, watching]);

  return null;
}
