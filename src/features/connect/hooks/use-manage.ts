import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { sourceName, syncAge } from '@/shared/health-blocked/blocked-view';
import { HealthSourceError, type HealthRepository } from '@/shared/health/health-repository';
import { formatDayMonth } from '@/shared/health/local-date';
import { useHealthRepository } from '@/shared/health/repository-context';
import type { HealthAccess } from '@/shared/health/types';
import { HEALTH_WEEK_KEY } from '@/shared/health/use-health-week';

import { CONNECT_TYPES } from './use-connect';

export type ManageOs = 'android' | 'ios';
export type ManageRow = { id: string; label: string; use: string; status: 'ALLOWED' | 'OFF' | 'DATA SEEN' | 'NO DATA YET' };
type ManageView =
  | { status: 'loading' }
  | { status: 'error'; retry(): void }
  | {
      status: 'connected';
      source: string;
      statusLine: string;
      head: string;
      rows: ManageRow[];
      history: { offered: boolean; pending: boolean; error: string | null; allow(): void };
      settings: { error: string | null; open(): void };
    }
  | { status: 'stopped'; source: string; statusLine: string; resume: { pending: boolean; error: string | null; run(): void } };
export type ManageState = ManageView & {
  os: ManageOs;
  disconnect(): Promise<void>; // rejects DISCONNECT_FAILED; resets ['health'] either way
};

export const MANAGE_KEY = ['health', 'manage'] as const;

const PAST_FAILED = "Couldn't ask for past data. Try again.";
const RESUME_FAILED = "Couldn't start reading. Try again.";

type ManageData = { access: HealthAccess; seen: boolean[] | null }; // seen: iOS only, CONNECT_TYPES order

// iOS hides grants, so a row shows whether data arrived; a failed count reads as none (AC 4).
async function readManage(repository: HealthRepository, os: ManageOs): Promise<ManageData> {
  const access = await repository.getAccess();
  if (access.status !== 'granted' || os !== 'ios') return { access, seen: null };
  const seen = await Promise.all(
    CONNECT_TYPES.map((row) => repository.getHistoryCount(row.id).then((result) => result.status === 'ok', () => false)),
  );
  return { access, seen };
}

function useManageOs(): ManageOs {
  const params = useLocalSearchParams<{ platform?: string }>();
  return Platform.OS === 'ios' || (__DEV__ && params.platform === 'ios') ? 'ios' : 'android';
}

// Late answers drop their setState after unmount (AC 9).
function useMounted(): { current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

// The newest successful week read; a pending or failed one has dataUpdatedAt 0 (AC 5).
function useLastSync(): number {
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((notify: () => void) => cache.subscribe(notify), [cache]);
  return useSyncExternalStore(subscribe, () =>
    Math.max(0, ...cache.findAll({ queryKey: HEALTH_WEEK_KEY }).map((week) => week.state.dataUpdatedAt)),
  );
}

export function useManage(): ManageState {
  'use no memo'; // reads the clock and getLastDataDate at render
  const repository = useHealthRepository();
  const queryClient = useQueryClient();
  const os = useManageOs();
  const mounted = useMounted();
  const key = [...MANAGE_KEY, os] as const;
  const query = useQuery({ queryKey: key, queryFn: () => readManage(repository, os), retry: false });
  // A reset re-reads without blanking the screen, so an open sheet and its error stay (AC 9).
  const [kept, setKept] = useState<ManageData | undefined>(undefined);
  if (query.data !== undefined && query.data !== kept) setKept(query.data);
  const data = query.data ?? (query.isFetching ? kept : undefined);
  const [past, setPast] = useState<{ pending: boolean; error: string | null }>({ pending: false, error: null });
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [resume, setResume] = useState<{ pending: boolean; error: string | null }>({ pending: false, error: null });
  const busy = useRef({ past: false, disconnect: false, resume: false }); // one call per press until it settles
  const syncedAt = useLastSync();
  const access = data?.access;
  const gone = access !== undefined && access.status !== 'granted' && !(access.status === 'denied' && access.stopped);
  // Only a successful settled read leaves: a cached one may predate a regrant (AC 1).
  const leave = gone && query.isSuccess && !query.isFetching;
  const unread = gone && query.isError && !query.isFetching; // the re-read of a cached "no access" failed (AC 13)

  useEffect(() => {
    if (leave) router.dismissTo('/activity');
  }, [leave]);

  // Grants and sync can change in system settings while the app is away (AC 14).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      setSettingsError(null);
      void queryClient.refetchQueries({ queryKey: ['health'] });
    });
    return () => subscription.remove();
  }, [queryClient]);

  const source = sourceName(os);
  const disconnect = async () => {
    if (busy.current.disconnect) return;
    busy.current.disconnect = true;
    try {
      await repository.disconnect();
    } finally {
      busy.current.disconnect = false;
      void queryClient.resetQueries({ queryKey: ['health'] });
    }
  };
  const sheet = { os, disconnect };

  if (!data || unread) return query.isError ?{ ...sheet, status: 'error', retry: () => void query.refetch() } : { ...sheet, status: 'loading' };
  if (access?.status === 'denied' && access.stopped) {
    const last = repository.getLastDataDate();
    const run = async () => {
      if (busy.current.resume) return;
      busy.current.resume = true;
      setResume({ pending: true, error: null });
      let granted = false;
      try {
        granted = (await repository.requestAccess()).status === 'granted';
      } catch {
        granted = false;
      } finally {
        void queryClient.resetQueries({ queryKey: ['health'] });
        busy.current.resume = false;
      }
      if (mounted.current) setResume({ pending: false, error: granted ? null : RESUME_FAILED });
    };
    return {
      ...sheet,
      status: 'stopped',
      source,
      statusLine: last ? `DISCONNECTED · LAST DATA ${formatDayMonth(last).toUpperCase()}` : 'DISCONNECTED',
      resume: { ...resume, run: os === 'ios' ? () => void run() : () => router.push('/connect') },
    };
  }
  if (access?.status !== 'granted') return { ...sheet, status: 'loading' };

  const rows: ManageRow[] = CONNECT_TYPES.map((row, index) => ({
    id: row.id,
    label: row.label,
    use: row.use,
    status: data.seen
      ? data.seen[index]
        ? 'DATA SEEN'
        : 'NO DATA YET'
      : row.reads.every((type) => access.types.includes(type))
        ? 'ALLOWED'
        : 'OFF',
  }));
  const statusLine = syncedAt > 0 ? `CONNECTED · SYNCED ${syncAge(syncedAt, new Date().getTime())}` : 'CONNECTED';

  const allow = async () => {
    if (busy.current.past) return;
    busy.current.past = true;
    setPast({ pending: true, error: null });
    try {
      const next = await repository.requestPastData();
      queryClient.setQueryData<ManageData>(key, (old) => (old ? { ...old, access: next } : old));
      if (mounted.current) setPast({ pending: false, error: null });
    } catch (error) {
      if (mounted.current) setPast({ pending: false, error: error instanceof HealthSourceError ? error.message : PAST_FAILED });
    } finally {
      busy.current.past = false;
    }
  };
  const open = async () => {
    setSettingsError(null);
    try {
      await repository.openSettings();
    } catch (error) {
      if (mounted.current) setSettingsError(error instanceof HealthSourceError ? error.message : `Couldn't open ${source}. Try again.`);
    }
  };

  return {
    ...sheet,
    status: 'connected',
    source,
    statusLine,
    head:
      os === 'ios'
        ? `VOLO ASKS FOR · ${CONNECT_TYPES.length} TYPES · READ ONLY`
        : `VOLO READS · ${rows.filter((row) => row.status === 'ALLOWED').length} OF ${CONNECT_TYPES.length} TYPES · READ ONLY`,
    rows,
    history: { offered: os === 'android' && access.pastData === 'offered', ...past, allow: () => void allow() },
    settings: { error: settingsError, open: () => void open() },
  };
}
