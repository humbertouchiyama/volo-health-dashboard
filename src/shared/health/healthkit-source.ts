import type { HealthRepository } from './health-repository';
import { READ_FAILED, type HealthAccess, type HealthWeekResult, type RepositoryResult } from './types';

// Placeholder until Task 4 (plan u5).
export class HealthKitSource implements HealthRepository {
  async getAccess(): Promise<HealthAccess> {
    throw new Error(READ_FAILED);
  }
  async requestAccess(): Promise<HealthAccess> {
    throw new Error(READ_FAILED);
  }
  async getWeek(): Promise<HealthWeekResult> {
    throw new Error(READ_FAILED);
  }
  async getHistoryCount(): Promise<RepositoryResult<number>> {
    throw new Error(READ_FAILED);
  }
  async openSettings(): Promise<void> {
    throw new Error(READ_FAILED);
  }
}
