import { getActiveScenario, type Scenario } from '@/shared/visual/scenario';

import type { Transport } from './api-client';
import { FIXTURE } from './fixtures';
import { LabsError } from './types';

export const FAKE_BASE_URL = 'https://labs.fake.volo';

// Scenario is read per call so visual renders can force offline, pending and seeded (spec 06 AC 4).
export function createFakeTransport(opts: {
  isOnline: () => Promise<boolean>;
  latencyMs?: number;
  scenario?: () => Scenario | null;
}): Transport {
  const { isOnline, latencyMs = 800, scenario = getActiveScenario } = opts;
  return async ({ url }) => {
    const flags = scenario()?.flags;
    if (flags?.labs === 'pending') return new Promise(() => {});
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    if (flags?.network === 'offline' || !(await isOnline())) throw new LabsError('offline');
    // String path match: RN's URL polyfill lacks pathname.
    if (url.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0] !== '/v1/report') return { status: 404, body: '' };
    return { status: 200, body: JSON.stringify(FIXTURE) };
  };
}
