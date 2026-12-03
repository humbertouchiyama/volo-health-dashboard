import {
  aggregateGroupByPeriod,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';

import type { RepositoryResult, TodaySummary } from '../types';
import { toStepDays, type StepDay } from './health-connect-mapper';
import { HealthSourceError, type HealthRepository } from './health-repository';
import { toLocalDate } from './local-date';

const STEPS_READ = { accessType: 'read', recordType: 'Steps' } as const;
const WEEK_DAYS = 7;

type Granted = { accessType: string; recordType: string };
const hasStepsRead = (permissions: Granted[]) =>
  permissions.some((p) => p.accessType === STEPS_READ.accessType && p.recordType === STEPS_READ.recordType);

export class HealthConnectSource implements HealthRepository {
  private readonly now: () => Date;
  private ready: Promise<void> | null = null;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
  }

  async getTodaySummary(): Promise<RepositoryResult<TodaySummary>> {
    await this.ensureReady();
    if (!hasStepsRead(await getGrantedPermissions())) return { status: 'permissionDenied' };

    const days = await this.readDailySteps(WEEK_DAYS);
    if (!days.some((day) => day.hasData)) return { status: 'empty' };

    const today = days[days.length - 1];
    return {
      status: 'ok',
      data: {
        date: toLocalDate(this.now()),
        steps: today.hasData ? today.count : null,
        stepsWeek: days.map(({ date, count }) => ({ date, count })),
        heartRate: [],
        sleep: null,
      },
    };
  }

  async requestPermissions(): Promise<boolean> {
    await this.ensureReady();
    return hasStepsRead(await requestPermission([STEPS_READ]));
  }

  openSettings(): void {
    openHealthConnectSettings();
  }

  // Calendar-day steps keep DST days at 23 or 25 hours; Health Connect slices by local day.
  private async readDailySteps(days: number): Promise<StepDay[]> {
    const now = this.now();
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const dates = Array.from({ length: days }, (_, i) => toLocalDate(new Date(y, m, d - (days - 1 - i))));
    const groups = await aggregateGroupByPeriod({
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: new Date(y, m, d - (days - 1)).toISOString(),
        endTime: new Date(y, m, d + 1).toISOString(),
      },
      timeRangeSlicer: { period: 'DAYS', length: 1 },
    });
    return toStepDays(groups, dates);
  }

  private async ensureReady(): Promise<void> {
    const status = await getSdkStatus();
    if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
      throw new HealthSourceError('updateRequired');
    }
    if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) throw new HealthSourceError('notInstalled');

    const ready = (this.ready ??= initialize().then((ok) => {
      if (!ok) throw new Error('Could not connect to Health Connect.');
    }));
    try {
      await ready;
    } catch (error) {
      if (this.ready === ready) this.ready = null;
      throw error;
    }
  }
}
