import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useHealthRepository } from '@/shared/health/repository-context';

export type BlockedKind = 'denied' | 'notInstalled' | 'unsupported';
export type HealthAccessState =
  | { status: 'checking' }
  | { status: 'granted' }
  | { status: 'blocked'; kind: BlockedKind; lastData: string | null; stopped: boolean } // stopped: disconnected in Volo (u11)
  | { status: 'error'; retry(): void };

export const HEALTH_ACCESS_KEY = ['health', 'access'] as const;

// For a view behind a granted gate: a failed open reads access again, so the gate can take over.
export function useSettingsLink(): { failed: boolean; open(): void; clear(): void } {
  const repository = useHealthRepository();
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') setFailed(false);
    });
    return () => subscription.remove();
  }, []);
  const open = async () => {
    setFailed(false);
    try {
      await repository.openSettings();
    } catch {
      setFailed(true);
      void queryClient.refetchQueries({ queryKey: HEALTH_ACCESS_KEY });
    }
  };
  return { failed, open: () => void open(), clear: () => setFailed(false) };
}

export function useHealthAccess({ enabled = true }: { enabled?: boolean } = {}): HealthAccessState {
  'use no memo'; // getLastDataDate is mutable source state; the compiler would cache it on `repository`
  const repository = useHealthRepository();
  const { data, isError, refetch } = useQuery({
    queryKey: HEALTH_ACCESS_KEY,
    queryFn: () => repository.getAccess(),
    retry: false,
    enabled,
  });

  // Access can change in system settings while the app is away.
  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refetch();
    });
    return () => subscription.remove();
  }, [enabled, refetch]);

  const retry = () => void refetch();

  if (isError && data?.status !== 'granted') return { status: 'error', retry }; // a failed re-read keeps a granted screen
  if (!data) return { status: 'checking' };
  if (data.status === 'granted') return { status: 'granted' };
  return {
    status: 'blocked',
    kind: data.status === 'updateRequired' ? 'notInstalled' : data.status,
    lastData: repository.getLastDataDate(),
    stopped: data.status === 'denied' && data.stopped === true,
  };
}
