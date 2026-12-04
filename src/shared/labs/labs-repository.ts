import type { LabsApiClient } from './api-client';
import type { LabsCache } from './labs-cache';
import { LabsError, type LabsSnapshot } from './types';

export interface LabsRepository {
  getReport(): Promise<LabsSnapshot>;
}

// One client call; offline or server falls back to the same-base-URL cache (spec 06 AC 6).
export function createRepository(deps: { client: LabsApiClient; cache: LabsCache; now: () => Date }): LabsRepository {
  const { client, cache, now } = deps;
  return {
    async getReport() {
      try {
        const report = await client.getReport();
        const savedAt = now().toISOString();
        try {
          await cache.write({ baseUrl: client.baseUrl, report, savedAt });
        } catch {
          // A failed write only loses the offline copy (spec 06 AC 6).
        }
        return { source: 'network', report, savedAt };
      } catch (e) {
        const error = e instanceof LabsError ? e : new LabsError('offline');
        if (error.reason === 'invalid') throw error;
        const hit = await cache.read(client.baseUrl).catch(() => null);
        if (!hit) throw error;
        return { source: 'cache', report: hit.report, savedAt: hit.savedAt, reason: error.reason };
      }
    },
  };
}
