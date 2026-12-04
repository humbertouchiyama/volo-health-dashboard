import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { FakeSource } from '../fake-source';
import type { HealthRepository } from '../health-repository';
import { HealthRepositoryProvider } from '../repository-context';
import { READ_FAILED } from '../types';
import { HEALTH_WEEK_KEY, useHealthWeek } from '../use-health-week';
import { zone2Band } from '../zone2';

const clients: QueryClient[] = [];

// No gc timers, so jest exits.
function setup(repository: HealthRepository) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>{children}</HealthRepositoryProvider>
    </QueryClientProvider>
  );
  return { client, wrapper };
}

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.restoreAllMocks();
});

test('resolves the week with the band for the age, under the shared key', async () => {
  const { client, wrapper } = setup(new FakeSource());

  const { result } = await renderHook(() => useHealthWeek(37), { wrapper });

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data).toMatchObject({ status: 'ok', data: { zone2Band: zone2Band(37) } });
  expect(HEALTH_WEEK_KEY).toEqual(['health', 'week']);
  expect(client.getQueryData(['health', 'week', 37])).toBe(result.current.data);
});

test('enabled false makes no call', async () => {
  const source = new FakeSource();
  const getWeek = jest.spyOn(source, 'getWeek');
  const { wrapper } = setup(source);

  const { result } = await renderHook(() => useHealthWeek(null, { enabled: false }), { wrapper });

  expect(result.current.fetchStatus).toBe('idle');
  expect(getWeek).not.toHaveBeenCalled();
});

test('AC 10 a rejecting repository errors after exactly one call', async () => {
  const source = new FakeSource();
  const getWeek = jest.spyOn(source, 'getWeek').mockRejectedValue(new Error(READ_FAILED));
  const { wrapper } = setup(source);

  const { result } = await renderHook(() => useHealthWeek(37), { wrapper });

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(getWeek).toHaveBeenCalledTimes(1);
  expect(getWeek).toHaveBeenCalledWith({ age: 37 });
});
