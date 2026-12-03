import type { RepositoryResult, TodaySummary } from '../types';

export interface HealthRepository {
  getTodaySummary(): Promise<RepositoryResult<TodaySummary>>;
  requestPermissions(): Promise<boolean>;
}
