import { createContext, useContext, type ReactNode } from 'react';

import type { HealthRepository } from './health-repository';

const HealthRepositoryContext = createContext<HealthRepository | null>(null);

export function HealthRepositoryProvider({ repository, children }: { repository: HealthRepository; children: ReactNode }) {
  return <HealthRepositoryContext.Provider value={repository}>{children}</HealthRepositoryContext.Provider>;
}

export function useHealthRepository(): HealthRepository {
  const repository = useContext(HealthRepositoryContext);
  if (!repository) throw new Error('useHealthRepository needs a HealthRepositoryProvider');
  return repository;
}
