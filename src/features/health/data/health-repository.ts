import type { HeartRateSample, RepositoryResult, SleepSession, StepsDay, TodaySummary } from '../types';

export interface HealthRepository {
  getTodaySummary(): Promise<RepositoryResult<TodaySummary>>;
  getStepsHistory(days: number): Promise<RepositoryResult<StepsDay[]>>; // ends today, oldest first
  getHeartRate(date: string): Promise<RepositoryResult<HeartRateSample[]>>; // date: local YYYY-MM-DD
  getSleep(date: string): Promise<RepositoryResult<SleepSession>>; // latest finished night as of date
  requestPermissions(): Promise<boolean>;
  openSettings?(): Promise<void>;
}

export type HealthSourceErrorReason = 'notInstalled' | 'updateRequired';

const MESSAGES: Record<HealthSourceErrorReason, string> = {
  notInstalled: 'Health Connect is not installed on this phone. Install it from the Play Store, then try again.',
  updateRequired: 'Install or update Health Connect from the Play Store, then try again.',
};

// Message is safe to show: it never carries native text or health values.
export class HealthSourceError extends Error {
  constructor(readonly reason: HealthSourceErrorReason) {
    super(MESSAGES[reason]);
    this.name = 'HealthSourceError';
  }
}
