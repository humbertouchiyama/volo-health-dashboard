import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { FakeSource } from '../fake-source';
import { HealthRepositoryProvider, useHealthRepository } from '../repository-context';

test('AC 11 the hook returns the provided instance', async () => {
  const repository = new FakeSource();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HealthRepositoryProvider repository={repository}>{children}</HealthRepositoryProvider>
  );

  const { result } = await renderHook(() => useHealthRepository(), { wrapper });

  expect(result.current).toBe(repository);
});

test('AC 11 the hook fails without a provider', async () => {
  await expect(async () => await renderHook(() => useHealthRepository())).rejects.toThrow(
    new Error('useHealthRepository needs a HealthRepositoryProvider'),
  );
});
