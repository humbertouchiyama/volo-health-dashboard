import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';

import HistoryRoute from '@/app/(tabs)/history';

import { FakeSource } from '../../data/fake-source';
import { HealthSourceError, type HealthRepository } from '../../data/health-repository';
import { HealthRepositoryProvider } from '../../data/repository-context';
import { toHistoryRows } from '../../hooks/use-history';
import type { RepositoryResult, StepsDay } from '../../types';
import { HistoryScreen } from '../history-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const SETTINGS = 'Open Health Connect settings';
const ROW = /steps$/;
const WEEK: StepsDay[] = [
  { date: '2026-11-30', count: 8265 },
  { date: '2026-12-01', count: 10102 },
  { date: '2026-12-02', count: 6482 },
];

const clients: QueryClient[] = [];

beforeEach(() => {
  // Only Date is faked: today is 2026-12-02, timers stay real.
  jest.useFakeTimers({
    now: new Date(2026, 11, 2, 12),
    doNotFake: [
      'cancelAnimationFrame',
      'cancelIdleCallback',
      'clearImmediate',
      'clearInterval',
      'clearTimeout',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'requestIdleCallback',
      'setImmediate',
      'setInterval',
      'setTimeout',
    ],
  });
});

afterEach(async () => {
  await act(async () => {
    clients.splice(0).forEach((client) => client.clear());
  });
  jest.useRealTimers();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

async function renderHistory(repository: HealthRepository = new FakeSource(), element: ReactElement = <HistoryScreen />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>{element}</HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return client;
}

const ok = (data: StepsDay[]): RepositoryResult<StepsDay[]> => ({ status: 'ok', data });

// Answers in turn; the last answer repeats.
function stub(...answers: (RepositoryResult<StepsDay[]> | Error)[]) {
  const source = new FakeSource();
  let call = 0;
  const read = jest.spyOn(source, 'getStepsHistory').mockImplementation(async () => {
    const answer = answers[Math.min(call++, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { source, read };
}

const rowLabels = () => screen.getAllByRole('button', { name: ROW }).map((row) => row.props.accessibilityLabel);

function expectTitle() {
  expect(screen.getByRole('header', { name: 'History' })).toBeOnTheScreen();
}

test('AC 1 shows the loading skeleton while the read is pending', async () => {
  const source = new FakeSource();
  jest.spyOn(source, 'getStepsHistory').mockImplementation(() => new Promise<never>(() => {}));

  await renderHistory(source);

  expect(screen.getByTestId('summary-loading')).toBeOnTheScreen();
  expectTitle();
  expect(screen.queryByText('Steps, last 7 days')).not.toBeOnTheScreen();
});

test('AC 1 reads seven days', async () => {
  const source = new FakeSource();
  const read = jest.spyOn(source, 'getStepsHistory');

  await renderHistory(source);

  expect(await screen.findByText('Steps, last 7 days')).toBeOnTheScreen();
  expect(read).toHaveBeenCalledWith(7);
});

test('AC 2 shows one row per day, newest first, with the repository counts', async () => {
  const result = await new FakeSource().getStepsHistory(7);
  if (result.status !== 'ok') throw new Error('fake is not ready');
  const newestFirst = [...result.data].reverse();

  await renderHistory(new FakeSource(), <HistoryRoute />);
  await screen.findByText('Steps, last 7 days');

  expectTitle();
  const labels = rowLabels();
  expect(labels).toHaveLength(newestFirst.length);
  newestFirst.forEach(({ count }, i) => {
    expect(labels[i]).toContain(`, ${count.toLocaleString('en-US')} steps`);
    expect(screen.getByText(count.toLocaleString('en-US'))).toBeOnTheScreen();
  });
  expect(labels[0]).toMatch(/^Today, 2 Dec, /);
  expect(labels[1]).toMatch(/^Tue, 1 Dec, /);
  expect(labels[6]).toMatch(/^Thu, 26 Nov, /);
  expect(screen.getByText('Today')).toBeOnTheScreen();
  expect(screen.getByText('26 Nov')).toBeOnTheScreen();
});

test('AC 2 no row reads Today when the newest day is older', async () => {
  await renderHistory(stub(ok(WEEK.slice(0, 2))).source);
  await screen.findByText('Steps, last 7 days');

  expect(screen.queryByText('Today')).not.toBeOnTheScreen();
  expect(rowLabels()[0]).toBe('Tue, 1 Dec, 10,102 steps');
});

test('AC 2 the date of today is read again on a later render', async () => {
  const { source } = stub(ok(WEEK));
  const client = await renderHistory(source);
  await screen.findByText('Today');

  jest.setSystemTime(new Date(2026, 11, 3, 12));
  await act(() => client.resetQueries({ queryKey: ['health'] }));

  await waitFor(() => expect(rowLabels()[0]).toBe('Wed, 2 Dec, 6,482 steps'));
  expect(screen.queryByText('Today')).not.toBeOnTheScreen();
});

test('AC 3 bars are relative to the best day', async () => {
  await renderHistory(stub(ok(WEEK)).source);
  await screen.findByText('Steps, last 7 days');

  expect(screen.getByTestId('history-bar-2026-12-01')).toHaveStyle({ width: '100%' });
  expect(screen.getByTestId('history-bar-2026-11-30')).toHaveStyle({ width: '82%' });
  expect(screen.getByTestId('history-bar-2026-12-02')).toHaveStyle({ width: '64%' });
});

test('AC 3 all counts of zero give zero percent', () => {
  const rows = toHistoryRows(
    WEEK.map((day) => ({ ...day, count: 0 })),
    '2026-12-02',
  );

  expect(rows.map((row) => row.percent)).toEqual([0, 0, 0]);
});

test('AC 4 pressing a row opens the steps detail', async () => {
  await renderHistory(stub(ok(WEEK)).source);
  await screen.findByText('Steps, last 7 days');

  for (const row of screen.getAllByRole('button', { name: ROW })) {
    jest.mocked(router.push).mockClear();
    await fireEvent.press(row);

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/detail/[metric]', params: { metric: 'steps' } });
  }
});

test.each([
  ['empty', 'No health records yet', 'Refresh'],
  ['error', 'Could not read Health Connect', 'Try again'],
  ['permissionDenied', 'Allow access to see your data', 'Allow access'],
] as const)('AC 5 %s shows its state view under the title', async (scenario, heading, button) => {
  await renderHistory(new FakeSource({ scenario }));

  expect(await screen.findByText(heading)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: button })).toBeOnTheScreen();
  expectTitle();
});

test('AC 5 an ok result with no days is empty', async () => {
  await renderHistory(stub(ok([])).source);

  expect(await screen.findByText('No health records yet')).toBeOnTheScreen();
  expect(screen.getByText('Health Connect has no steps for the last 7 days. Add data there, then refresh.')).toBeOnTheScreen();
});

test('AC 5 error copy is fixed for a raw error and specific for a source error', async () => {
  await renderHistory(stub(new Error('MARKER-raw')).source);

  expect(
    await screen.findByText('Something went wrong while reading your data. Nothing was changed. Try again.'),
  ).toBeOnTheScreen();
  expect(screen.queryByText(/MARKER/)).not.toBeOnTheScreen();
  await screen.unmount();

  const error = new HealthSourceError('notInstalled');
  await renderHistory(stub(error).source);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
});

test('AC 5 Try again reads again and reaches the rows', async () => {
  const { source, read } = stub(new Error('boom'), ok(WEEK));
  await renderHistory(source);

  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('10,102')).toBeOnTheScreen();
  expect(read).toHaveBeenCalledTimes(2);
});

test('AC 5 Allow access requests permissions, drops all health data and reaches the rows', async () => {
  const { source, read } = stub({ status: 'permissionDenied' }, ok(WEEK));
  const request = jest.spyOn(source, 'requestPermissions').mockResolvedValue(true);
  const client = await renderHistory(source);
  await screen.findByText('Allow access to see your data');
  client.setQueryData(['health', 'today'], 'summary data');
  client.setQueryData(['other'], 'other data');

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  expect(await screen.findByText('10,102')).toBeOnTheScreen();
  expect(request).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(2);
  expect(client.getQueryData(['health', 'today'])).toBeUndefined();
  expect(client.getQueryData(['other'])).toBe('other data');
});

test.each([
  ['refused', () => Promise.resolve(false)],
  ['rejected', () => Promise.reject(new Error('dismissed'))],
])('AC 5 a %s request still reads again', async (_name, answer) => {
  const { source, read } = stub({ status: 'permissionDenied' });
  jest.spyOn(source, 'requestPermissions').mockImplementation(answer);
  await renderHistory(source);
  await screen.findByText('Allow access to see your data');

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Allow access to see your data')).toBeOnTheScreen();
});

test('AC 6 date labels hold across a month boundary and the input is not reordered', () => {
  const days = [
    { date: '2026-11-30', count: 50 },
    { date: '2026-12-01', count: 100 },
  ];
  const input = [...days];

  expect(toHistoryRows(input, '2026-12-01')).toEqual([
    { date: '2026-12-01', dayLabel: 'Today', dateLabel: '1 Dec', count: 100, percent: 100 },
    { date: '2026-11-30', dayLabel: 'Mon', dateLabel: '30 Nov', count: 50, percent: 50 },
  ]);
  expect(input).toEqual(days);
});

test('AC 7 Refresh on empty reads again and reaches the rows', async () => {
  const { source, read } = stub({ status: 'empty' }, ok(WEEK));
  const client = await renderHistory(source);
  await screen.findByText('No health records yet');
  client.setQueryData(['health', 'today'], 'summary data');

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));

  expect(await screen.findByText('10,102')).toBeOnTheScreen();
  expect(read).toHaveBeenCalledTimes(2);
  expect(client.getQueryData(['health', 'today'])).toBe('summary data');
});

test('AC 8 the settings button calls openSettings once', async () => {
  const openSettings = jest.fn();
  await renderHistory(Object.assign(new FakeSource({ scenario: 'permissionDenied' }), { openSettings }));

  await fireEvent.press(await screen.findByRole('button', { name: SETTINGS }));

  expect(openSettings).toHaveBeenCalledTimes(1);
});

test('f1 u2 History: a refused settings open reads again and shows why', async () => {
  const error = new HealthSourceError('notInstalled');
  const { source } = stub({ status: 'permissionDenied' }, error);
  const openSettings = jest.fn().mockRejectedValue(error);
  const client = await renderHistory(Object.assign(source, { openSettings }));
  const button = await screen.findByRole('button', { name: SETTINGS });
  client.setQueryData(['health', 'today'], 'old data');

  await fireEvent.press(button);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(client.getQueryData(['health', 'today'])).toBeUndefined();
});

test('AC 8 there is no settings button without openSettings', async () => {
  await renderHistory(new FakeSource({ scenario: 'permissionDenied' }));
  await screen.findByText('Allow access to see your data');

  expect(screen.queryByText(SETTINGS)).not.toBeOnTheScreen();
});

test.each([
  ['denied', { status: 'permissionDenied' } as const, 'Allow access to see your data'],
  ['ready', ok(WEEK), '10,102'],
])('AC 9 a reset of health queries makes a %s History read again', async (_name, first, shown) => {
  const { source, read } = stub(first, ok([{ date: '2026-12-02', count: 15000 }]));
  const client = await renderHistory(source);
  await screen.findByText(shown);

  await act(() => client.resetQueries({ queryKey: ['health'] }));

  expect(await screen.findByText('15,000')).toBeOnTheScreen();
  expect(read).toHaveBeenCalledTimes(2);
});
