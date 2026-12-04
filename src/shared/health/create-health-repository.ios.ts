import { Platform } from 'react-native';

import { FakeSource } from './fake-source';
import type { HealthRepository } from './health-repository';
import { HealthKitSource } from './healthkit-source';

// iOS only: Metro never resolves this file for Android (spec AC 14).
export function createHealthRepository(
  os: string = Platform.OS,
  source: string | undefined = process.env.EXPO_PUBLIC_HEALTH_SOURCE,
): HealthRepository {
  return os === 'ios' && source !== 'fake' ? new HealthKitSource() : new FakeSource();
}
