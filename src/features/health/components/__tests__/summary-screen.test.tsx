import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FakeSource } from '../../data/fake-source';
import { HealthSourceError, type HealthRepository } from '../../data/health-repository';
import { HealthRepositoryProvider } from '../../data/repository-context';
import type { RepositoryResult, SleepStage, TodaySummary } from '../../types';
import { SummaryScreen } from '../summary-screen';

const ERROR_COPY = 'Something went wrong while reading your data. Nothing was changed. Try again.';

const clients: QueryClient[] = [];

afterEach(async () => {
  await act(async () => {
    clients.splice(0).forEach((client) => client.clear());
  });
});

async function renderScreen(repository: HealthRepository) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>
        <SummaryScreen />
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return client;
}

type Result = RepositoryResult<TodaySummary>;

function stubRepository() {
  return {
    getTodaySummary: jest.fn<Promise<Result>, []>(),
    getStepsHistory: jest.fn(),
    getHeartRate: jest.fn(),
    getSleep: jest.fn(),
    requestPermissions: jest.fn<Promise<boolean>, []>(),
  };
}

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

const samples = (...values: number[]) => values.map((bpm, i) => ({ time: at(2, 8, i), bpm }));

function summary(overrides: Partial<TodaySummary> = {}): TodaySummary {
  return {
    date: '2026-12-02',
    steps: 6482,
    stepsWeek: [],
    heartRate: samples(72, 56, 90, 61),
    sleep: { start: at(1, 22, 48), end: at(2, 6), stages: [] },
    ...overrides,
  };
}

const ok = (overrides: Partial<TodaySummary> = {}): Result => ({ status: 'ok', data: summary(overrides) });

async function renderReady(overrides: Partial<TodaySummary> = {}) {
  const repository = stubRepository();
  repository.getTodaySummary.mockResolvedValue(ok(overrides));
  await renderScreen(repository);
  await screen.findByText('Steps');
}

// JSON.stringify would turn a NaN number into null.
const treeText = () => JSON.stringify(screen.toJSON(), (_key, value) => (Number.isNaN(value) ? 'NaN' : value));

const stageSegments = () => screen.queryAllByTestId(/^sleep-stage-/);

test('AC 1 shows the title and the skeleton while the read is unresolved', async () => {
  const repository = stubRepository();
  repository.getTodaySummary.mockReturnValue(new Promise(() => {}));

  await renderScreen(repository);

  expect(screen.getByText('Today')).toBeOnTheScreen();
  expect(screen.getByTestId('summary-loading')).toBeOnTheScreen();
});

test('AC 2 the ready scenario shows the three cards', async () => {
  await renderScreen(new FakeSource({ scenario: 'ready' }));

  expect(await screen.findByText('Steps')).toBeOnTheScreen();
  expect(screen.getByText('Heart rate')).toBeOnTheScreen();
  expect(screen.getByText('Sleep')).toBeOnTheScreen();
  expect(screen.queryByTestId('summary-loading')).not.toBeOnTheScreen();
});

test.each([
  ['empty', 'No health records yet', 'Refresh'],
  ['error', 'Could not read Health Connect', 'Try again'],
  ['permissionDenied', 'Allow access to see your data', 'Allow access'],
] as const)('AC 2 the %s scenario shows its title and button', async (scenario, title, button) => {
  await renderScreen(new FakeSource({ scenario }));

  expect(await screen.findByText(title)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: button })).toBeOnTheScreen();
});

test('AC 3 computes every number of the ready state from the data', async () => {
  await renderReady();

  for (const text of [
    'Wed 2 Dec',
    '6,482',
    'of 8,000',
    '81% of daily goal',
    '61',
    'bpm now',
    'Resting 56 bpm today',
    '7h 12m',
    'Last night, 22:48 to 06:00',
  ]) {
    expect(screen.getByText(text)).toBeOnTheScreen();
  }
  expect(screen.getByTestId('heart-rate-sparkline')).toBeOnTheScreen();
  expect(screen.queryByText(/Synced/)).not.toBeOnTheScreen();
});

test('AC 4 caps the goal percentage at 100', async () => {
  await renderReady({ steps: 12034 });

  expect(screen.getByText('12,034')).toBeOnTheScreen();
  expect(screen.getByText('100% of daily goal')).toBeOnTheScreen();
});

test('AC 4 zero steps is a value', async () => {
  await renderReady({ steps: 0 });

  expect(screen.getByText('0')).toBeOnTheScreen();
  expect(screen.getByText('0% of daily goal')).toBeOnTheScreen();
  expect(screen.queryByText('No data')).not.toBeOnTheScreen();
});

test('AC 4 missing steps, samples and sleep show No data', async () => {
  await renderReady({ steps: null, heartRate: [], sleep: null });

  expect(screen.getAllByText('No data')).toHaveLength(3);
  expect(screen.queryByTestId('heart-rate-sparkline')).not.toBeOnTheScreen();
  expect(stageSegments()).toHaveLength(0);
});

test('AC 4 a single sample draws no sparkline and no NaN', async () => {
  await renderReady({ heartRate: samples(64) });

  expect(screen.getByText('64')).toBeOnTheScreen();
  expect(screen.getByText('Resting 64 bpm today')).toBeOnTheScreen();
  expect(screen.queryByTestId('heart-rate-sparkline')).not.toBeOnTheScreen();
  expect(treeText()).not.toContain('NaN');
});

test('AC 4 equal samples draw a flat sparkline without NaN', async () => {
  await renderReady({ heartRate: samples(64, 64, 64) });

  expect(screen.getByTestId('heart-rate-sparkline')).toBeOnTheScreen();
  expect(treeText()).not.toContain('NaN');
  expect(treeText()).toContain('M0 18 150 18 300 18');
});

test('AC 5 renders one segment per present stage kind, in a fixed order', async () => {
  const stage = (kind: SleepStage['kind'], from: number, to: number): SleepStage => ({
    kind,
    start: at(2, 0, from),
    end: at(2, 0, to),
  });
  await renderReady({
    sleep: {
      start: at(2, 0),
      end: at(2, 1),
      stages: [stage('unknown', 0, 5), stage('rem', 5, 15), stage('deep', 15, 35), stage('rem', 35, 50), stage('light', 50, 60)],
    },
  });

  const segments = stageSegments();
  expect(segments.map((segment) => segment.props.testID)).toEqual([
    'sleep-stage-deep',
    'sleep-stage-light',
    'sleep-stage-rem',
    'sleep-stage-unknown',
  ]);
  const widths = segments.map((segment) => StyleSheet.flatten(segment.props.style).flex / 60_000);
  expect(widths).toEqual([20, 10, 25, 5]);
});

test('AC 6 shows fixed error copy, then recovers on Try again', async () => {
  const repository = stubRepository();
  repository.getTodaySummary.mockRejectedValueOnce(new Error('MARKER-raw-failure')).mockResolvedValue(ok());
  await renderScreen(repository);

  expect(await screen.findByText(ERROR_COPY)).toBeOnTheScreen();
  expect(screen.queryByText(/MARKER/)).not.toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('6,482')).toBeOnTheScreen();
  expect(repository.getTodaySummary).toHaveBeenCalledTimes(2);
});

test('AC 7 Refresh on empty reads again and reaches ready', async () => {
  const repository = stubRepository();
  repository.getTodaySummary.mockResolvedValueOnce({ status: 'empty' }).mockResolvedValue(ok());
  await renderScreen(repository);
  await screen.findByText('No health records yet');

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));

  expect(await screen.findByText('6,482')).toBeOnTheScreen();
  expect(repository.getTodaySummary).toHaveBeenCalledTimes(2);
});

test('AC 8 Allow access requests permissions once and reaches ready', async () => {
  const repository = stubRepository();
  repository.getTodaySummary.mockResolvedValueOnce({ status: 'permissionDenied' }).mockResolvedValue(ok());
  repository.requestPermissions.mockResolvedValue(true);
  await renderScreen(repository);
  await screen.findByText('Allow access to see your data');

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  expect(await screen.findByText('6,482')).toBeOnTheScreen();
  expect(repository.requestPermissions).toHaveBeenCalledTimes(1);
});

test('AC 8 a rejected request reads again and returns to the denied view', async () => {
  const repository = stubRepository();
  repository.getTodaySummary.mockResolvedValue({ status: 'permissionDenied' });
  repository.requestPermissions.mockRejectedValue(new Error('dismissed'));
  await renderScreen(repository);
  await screen.findByText('Allow access to see your data');

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  await waitFor(() => expect(repository.getTodaySummary).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Allow access to see your data')).toBeOnTheScreen();
});

test.each([
  ['empty', 'Refresh'],
  ['permissionDenied', 'Allow access'],
] as const)('AC 16 the button on %s resets health queries only', async (status, button) => {
  const repository = stubRepository();
  repository.getTodaySummary.mockResolvedValueOnce({ status }).mockResolvedValue(ok());
  repository.requestPermissions.mockResolvedValue(true);
  const client = await renderScreen(repository);
  await screen.findByRole('button', { name: button });
  client.setQueryData(['health', 'probe'], 'health data');
  client.setQueryData(['other'], 'other data');

  await fireEvent.press(screen.getByRole('button', { name: button }));

  await screen.findByText('6,482');
  expect(client.getQueryData(['health', 'probe'])).toBeUndefined();
  expect(client.getQueryData(['other'])).toBe('other data');
});

const SETTINGS = 'Open Health Connect settings';

const stub = (over: Partial<HealthRepository>): HealthRepository => ({
  getTodaySummary: jest.fn(),
  getStepsHistory: jest.fn(),
  getHeartRate: jest.fn(),
  getSleep: jest.fn(),
  requestPermissions: jest.fn(async () => false),
  ...over,
});

test('u4 AC 9 a HealthSourceError shows its own message and Try again', async () => {
  const error = new HealthSourceError('notInstalled');
  await renderScreen(stub({ getTodaySummary: jest.fn().mockRejectedValue(error) }));

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(screen.queryByText(ERROR_COPY)).not.toBeOnTheScreen();
});

test('u4 AC 9 a plain native error shows the generic copy only', async () => {
  await renderScreen(stub({ getTodaySummary: jest.fn().mockRejectedValue(new Error('raw native text')) }));

  expect(await screen.findByText(ERROR_COPY)).toBeOnTheScreen();
  expect(screen.queryByText(/raw native text/)).not.toBeOnTheScreen();
});

test('u4 AC 9 the settings button calls openSettings once', async () => {
  const openSettings = jest.fn();
  await renderScreen(stub({ getTodaySummary: jest.fn().mockResolvedValue({ status: 'permissionDenied' }), openSettings }));

  await fireEvent.press(await screen.findByRole('button', { name: SETTINGS }));

  expect(openSettings).toHaveBeenCalledTimes(1);
});

test('u4 AC 9 FakeSource has no settings button', async () => {
  await renderScreen(new FakeSource({ scenario: 'permissionDenied' }));

  await screen.findByText('Allow access to see your data');
  expect(screen.queryByText(SETTINGS)).not.toBeOnTheScreen();
});

test('u4 a refused request keeps the settings button as the way out', async () => {
  const repository = stub({
    getTodaySummary: jest.fn().mockResolvedValue({ status: 'permissionDenied' }),
    openSettings: jest.fn(),
  });
  await renderScreen(repository);
  await screen.findByRole('button', { name: SETTINGS });

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  await waitFor(() => expect(repository.getTodaySummary).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('button', { name: SETTINGS })).toBeOnTheScreen();
  expect(repository.requestPermissions).toHaveBeenCalledTimes(1);
});

test('f1 u2 Summary: a refused settings open reads again and shows why', async () => {
  const error = new HealthSourceError('notInstalled');
  const client = await renderScreen(
    stub({
      getTodaySummary: jest.fn().mockResolvedValueOnce({ status: 'permissionDenied' }).mockRejectedValue(error),
      openSettings: jest.fn().mockRejectedValue(error),
    }),
  );
  const button = await screen.findByRole('button', { name: SETTINGS });
  client.setQueryData(['health', 'detail', 'steps'], 'old data');

  await fireEvent.press(button);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(client.getQueryData(['health', 'detail', 'steps'])).toBeUndefined();
});
