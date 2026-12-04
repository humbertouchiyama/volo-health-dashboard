import { createHealthRepository } from '../create-health-repository';
import { FakeSource } from '../fake-source';
import { HealthKitSource } from '../healthkit-source';

// Resolves create-health-repository.ios.ts under jest-expo (spec AC 14).
describe('createHealthRepository (iOS file)', () => {
  test.each([
    ['ios', undefined, HealthKitSource],
    ['ios', 'fake', FakeSource],
    ['android', undefined, FakeSource],
  ] as const)('AC 14 %s/%s', (os, src, Cls) => {
    expect(createHealthRepository(os, src)).toBeInstanceOf(Cls);
  });
});
