import type { HealthAccess, HealthWeekResult, HistoryType, RepositoryResult } from './types';

export interface HealthRepository {
  getAccess(): Promise<HealthAccess>;
  requestAccess(): Promise<HealthAccess>;
  getWeek(options: { age: number | null }): Promise<HealthWeekResult>;
  getHistoryCount(type: HistoryType): Promise<RepositoryResult<number>>; // last 30 local days
  openSettings(): Promise<void>; // rejects HealthSourceError and opens nothing when unavailable (f1 u2)
  getLastDataDate(): string | null; // local YYYY-MM-DD, in memory only (u7 spec)
}

export type HealthSourceErrorReason = 'notInstalled' | 'updateRequired' | 'unsupported';

const MESSAGES: Record<HealthSourceErrorReason, string> = {
  notInstalled: 'Health Connect is not installed on this phone. Install it from the Play Store, then try again.',
  updateRequired: 'Install or update Health Connect from the Play Store, then try again.',
  unsupported: 'This device has no health data store.',
};

// Message is safe to show: it never carries native text or health values.
export class HealthSourceError extends Error {
  constructor(readonly reason: HealthSourceErrorReason) {
    super(MESSAGES[reason]);
    this.name = 'HealthSourceError';
  }
}
