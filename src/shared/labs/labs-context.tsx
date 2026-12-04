import { createContext, useContext, type ReactNode } from 'react';

import type { LabsRepository } from './labs-repository';

export const LABS_QUERY_KEY = ['labs', 'report'] as const;

const LabsRepositoryContext = createContext<LabsRepository | null>(null);

export function LabsRepositoryProvider({ repository, children }: { repository: LabsRepository; children: ReactNode }) {
  return <LabsRepositoryContext.Provider value={repository}>{children}</LabsRepositoryContext.Provider>;
}

export function useLabsRepository(): LabsRepository {
  const repository = useContext(LabsRepositoryContext);
  if (!repository) throw new Error('useLabsRepository needs a LabsRepositoryProvider');
  return repository;
}
