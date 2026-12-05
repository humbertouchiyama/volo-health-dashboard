import type { CountType, HealthAccess, HealthDataType, HealthWeekResult, RepositoryResult } from './types';

export interface HealthRepository {
  getAccess(): Promise<HealthAccess>;
  requestAccess(types?: readonly HealthDataType[]): Promise<HealthAccess>; // no argument: all types; []: no sheet (u7 AC 1)
  requestPastData(): Promise<HealthAccess>; // u7 AC 4
  disconnect(): Promise<void>; // rejects DISCONNECT_FAILED (u7 AC 5)
  getWeek(options: { age: number | null }): Promise<HealthWeekResult>;
  getHistoryCount(type: CountType, options?: { since?: string }): Promise<RepositoryResult<number>>; // since: local YYYY-MM-DD, else last 30 local days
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
