import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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
export type ManageState =
  | { status: 'loading' }
  | { status: 'error'; retry(): void }
  | {
      status: 'connected';
      os: ManageOs;
      source: string;
      statusLine: string;
      head: string;
      rows: ManageRow[];
      history: { offered: boolean; pending: boolean; error: string | null; allow(): void };
      settings: { error: string | null; open(): void };
      disconnect(): Promise<void>; // rejects DISCONNECT_FAILED; resets ['health'] either way
    }
  | { status: 'stopped'; os: ManageOs; source: string; statusLine: string; resume: { pending: boolean; error: string | null; run(): void } };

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

export function useManage(): ManageState {
  'use no memo'; // reads the clock, the week cache and getLastDataDate at render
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
  const access = data?.access;
  const leave = access !== undefined && access.status !== 'granted' && !(access.status === 'denied' && access.stopped);

  useEffect(() => {
    if (leave) router.dismissTo('/activity');
  }, [leave]);

  // Grants and sync can change in system settings while the app is away (AC 14).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void queryClient.refetchQueries({ queryKey: ['health'] });
    });
    return () => subscription.remove();
  }, [queryClient]);

  const source = sourceName(os);

  if (!data) return query.isError ? { status: 'error', retry: () => void query.refetch() } : { status: 'loading' };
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
      status: 'stopped',
      os,
      source,
      statusLine: last ? `DISCONNECTED · LAST DATA ${formatDayMonth(last).toUpperCase()}` : 'DISCONNECTED',
      resume: { ...resume, run: os === 'ios' ? () => void run() : () => router.push('/connect') },
    };
  }
  if (access?.status !== 'granted') return { status: 'loading' };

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
  // A pending or failed week read has dataUpdatedAt 0 and says nothing about sync (AC 5).
  const synced = queryClient
    .getQueryCache()
    .findAll({ queryKey: HEALTH_WEEK_KEY })
    .map((query) => query.state.dataUpdatedAt)
    .filter((time) => time > 0);
  const statusLine = synced.length > 0 ? `CONNECTED · SYNCED ${syncAge(Math.max(...synced), new Date().getTime())}` : 'CONNECTED';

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

  return {
    status: 'connected',
    os,
    source,
    statusLine,
    head:
      os === 'ios'
        ? `VOLO ASKS FOR · ${CONNECT_TYPES.length} TYPES · READ ONLY`
        : `VOLO READS · ${rows.filter((row) => row.status === 'ALLOWED').length} OF ${CONNECT_TYPES.length} TYPES · READ ONLY`,
    rows,
    history: { offered: os === 'android' && access.pastData === 'offered', ...past, allow: () => void allow() },
    settings: { error: settingsError, open: () => void open() },
    disconnect,
  };
}
