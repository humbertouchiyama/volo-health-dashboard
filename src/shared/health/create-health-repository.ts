import { Platform } from 'react-native';

import { FakeSource } from './fake-source';
import { HealthConnectSource } from './health-connect-source';
import type { HealthRepository } from './health-repository';

// EXPO_PUBLIC_HEALTH_SOURCE=fake keeps the demo on FakeSource; Expo inlines it at build time.
export function createHealthRepository(
  os: string = Platform.OS,
  source: string | undefined = process.env.EXPO_PUBLIC_HEALTH_SOURCE,
): HealthRepository {
  if (os !== 'android' || source === 'fake') return new FakeSource();
  return new HealthConnectSource();
}
