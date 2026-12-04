import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactElement } from 'react';

import DetailRoute from '@/app/detail/[metric]';
import { Colors } from '@/constants/theme';

import { FakeSource } from '../../data/fake-source';
import { HealthSourceError, type HealthRepository } from '../../data/health-repository';
import { HealthRepositoryProvider } from '../../data/repository-context';
import type { DetailMetric } from '../../hooks/use-detail';
import type { HeartRateSample, SleepSession, SleepStage, StepsDay } from '../../types';
import { HeartRateChart, heartRateScale, StepsChart, stepsScale } from '../charts';
import { DetailScreen } from '../detail-screen';
import { SummaryScreen } from '../summary-screen';

jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() },
    useLocalSearchParams: jest.fn(),
    Redirect: ({ href }: { href: string }) => <Text>{`redirect:${href}`}</Text>,
  };
});

const ERROR_COPY = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const SETTINGS = 'Open Health Connect settings';
const TITLES: [DetailMetric, string][] = [
  ['steps', 'Steps'],
  ['heart-rate', 'Heart rate'],
  ['sleep', 'Sleep'],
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
  jest.mocked(router.canGoBack).mockReturnValue(true);
});

afterEach(async () => {
  await act(async () => {
    clients.splice(0).forEach((client) => client.clear());
  });
  jest.useRealTimers();
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

async function renderWith(element: ReactElement, repository: HealthRepository = new FakeSource()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>{element}</HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return client;
}

const renderDetail = (metric: DetailMetric, repository?: HealthRepository) =>
  renderWith(<DetailScreen metric={metric} />, repository);

const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

const WEEK: StepsDay[] = [
  { date: '2026-11-26', count: 7421 },
  { date: '2026-11-27', count: 9810 },
  { date: '2026-11-28', count: 12034 },
  { date: '2026-11-29', count: 4120 },
  { date: '2026-11-30', count: 8265 },
  { date: '2026-12-01', count: 10102 },
  { date: '2026-12-02', count: 6482 },
];

const samples = (...values: number[]): HeartRateSample[] => values.map((bpm, i) => ({ time: at(12, 2, i), bpm }));
const SAMPLES = samples(58, 56, 57, 71, 84, 76, 92, 68, 74, 81, 66, 61);

function night(): SleepSession {
  let minute = 0;
  const clock = (offset: number) => new Date(2026, 11, 1, 22, 48 + offset).toISOString();
  const lengths: [SleepStage['kind'], number][] = [
    ['awake', 30],
    ['light', 120],
    ['deep', 100],
    ['rem', 90],
    ['light', 80],
    ['unknown', 12],
  ];
  const stages = lengths.map(([kind, length]) => {
    const start = clock(minute);
    minute += length;
    return { kind, start, end: clock(minute) };
  });
  return { start: at(12, 1, 22, 48), end: at(12, 2, 6), stages };
}

function sourceWith({ days = WEEK, heart = SAMPLES, sleep = night() } = {}) {
  const source = new FakeSource();
  jest.spyOn(source, 'getStepsHistory').mockResolvedValue({ status: 'ok', data: days });
  jest.spyOn(source, 'getHeartRate').mockResolvedValue({ status: 'ok', data: heart });
  jest.spyOn(source, 'getSleep').mockResolvedValue({ status: 'ok', data: sleep });
  return source;
}

function expectFigure(label: string, value: string) {
  const figure = within(screen.getByTestId(`figure-${label}`));
  expect(figure.getByText(value)).toBeOnTheScreen();
  expect(figure.getByText(label)).toBeOnTheScreen();
}

function expectHeader(title: string) {
  expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Back' })).toBeOnTheScreen();
}

const processed = (color: string) => (0xff000000 + parseInt(color.slice(1), 16)) >>> 0;

const treeText = () => JSON.stringify(screen.toJSON(), (_key, value) => (Number.isNaN(value) ? 'NaN' : value));

test('AC 1 shows the steps chart and the three figures computed from the week', async () => {
  const source = sourceWith();
  await renderDetail('steps', source);

  expect(await screen.findByText('Last 7 days')).toBeOnTheScreen();
  expectFigure('Daily average', '8,319');
  expectFigure('Best day, Sat', '12,034');
  expectFigure('Days over goal', '4 of 7');
  expect(screen.getByRole('image', { name: 'Steps per day, last 7 days' })).toBeOnTheScreen();
  expect(source.getStepsHistory).toHaveBeenCalledWith(7);
});

test('AC 1 a tie for best day goes to the most recent, and the goal itself is not over goal', async () => {
  const days = [
    { date: '2026-11-30', count: 9000 },
    { date: '2026-12-01', count: 9000 },
    { date: '2026-12-02', count: 8000 },
  ];
  await renderDetail('steps', sourceWith({ days }));

  await screen.findByText('Last 7 days');
  expectFigure('Best day, Tue', '9,000');
  expectFigure('Days over goal', '2 of 3');
});

test('AC 2 shows the sample count and the lowest, average and highest bpm', async () => {
  const source = sourceWith();
  await renderDetail('heart-rate', source);

  expect(await screen.findByText('Today, 12 samples')).toBeOnTheScreen();
  expectFigure('Lowest bpm', '56');
  expectFigure('Average bpm', '70');
  expectFigure('Highest bpm', '92');
  expect(screen.getByRole('image', { name: 'Heart rate samples, today' })).toBeOnTheScreen();
  expect(source.getHeartRate).toHaveBeenCalledWith('2026-12-02');
});

test('AC 2 one sample is singular', async () => {
  await renderDetail('heart-rate', sourceWith({ heart: samples(64) }));

  expect(await screen.findByText('Today, 1 sample')).toBeOnTheScreen();
});

test('AC 3 shows duration, times and stage percentages of all stage time', async () => {
  const source = sourceWith();
  await renderDetail('sleep', source);

  expect(await screen.findByText('Last night, 7h 12m')).toBeOnTheScreen();
  expect(screen.getByText('22:48 to 06:00')).toBeOnTheScreen();
  expectFigure('Deep', '23%');
  expectFigure('Light', '46%');
  expectFigure('REM', '21%');
  expect(screen.getByTestId('sleep-stage-awake')).toBeOnTheScreen();
  expect(source.getSleep).toHaveBeenCalledWith('2026-12-02');
});

test('AC 3 with no stages the bar is omitted and the figures show a dash', async () => {
  await renderDetail('sleep', sourceWith({ sleep: { ...night(), stages: [] } }));

  await screen.findByText('22:48 to 06:00');
  expect(screen.getAllByText('–')).toHaveLength(3);
  expect(screen.queryAllByTestId(/^sleep-stage-/)).toHaveLength(0);
});

test.each(TITLES)('AC 4 %s loading shows the title and Back', async (metric, title) => {
  const source = new FakeSource();
  const pending = () => new Promise<never>(() => {});
  jest.spyOn(source, 'getStepsHistory').mockImplementation(pending);
  jest.spyOn(source, 'getHeartRate').mockImplementation(pending);
  jest.spyOn(source, 'getSleep').mockImplementation(pending);

  await renderDetail(metric, source);

  expect(screen.getByTestId('summary-loading')).toBeOnTheScreen();
  expectHeader(title);
});

test.each(TITLES)('AC 4 %s ready shows the title and Back', async (metric, title) => {
  await renderDetail(metric);

  await screen.findByText(/^(Last|Today)/);
  expectHeader(title);
});

test.each([
  ['empty', 'No health records yet', 'Refresh'],
  ['error', 'Could not read Health Connect', 'Try again'],
  ['permissionDenied', 'Allow access to see your data', 'Allow access'],
] as const)('AC 4 %s shows the title, Back and its button', async (scenario, heading, button) => {
  for (const [metric, title] of TITLES) {
    await renderDetail(metric, new FakeSource({ scenario }));

    expect(await screen.findByText(heading)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: button })).toBeOnTheScreen();
    expectHeader(title);
    await screen.unmount();
  }
});

test.each(['steps', 'heart-rate'] as const)('AC 4 %s ok with an empty array is empty', async (metric) => {
  await renderDetail(metric, sourceWith({ days: [], heart: [] }));

  expect(await screen.findByText('No health records yet')).toBeOnTheScreen();
});

test('AC 4 error copy is fixed for a raw error and specific for a source error', async () => {
  const source = new FakeSource();
  jest.spyOn(source, 'getSleep').mockRejectedValue(new Error('MARKER-raw'));
  await renderDetail('sleep', source);

  expect(await screen.findByText(ERROR_COPY)).toBeOnTheScreen();
  expect(screen.queryByText(/MARKER/)).not.toBeOnTheScreen();
  await screen.unmount();

  const error = new HealthSourceError('notInstalled');
  jest.spyOn(source, 'getSleep').mockRejectedValue(error);
  await renderDetail('sleep', source);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
});

test('AC 5 Try again reads again and reaches ready', async () => {
  const source = sourceWith();
  jest.mocked(source.getStepsHistory).mockRejectedValueOnce(new Error('boom'));
  await renderDetail('steps', source);

  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('8,319')).toBeOnTheScreen();
  expect(source.getStepsHistory).toHaveBeenCalledTimes(2);
});

test('AC 5 Refresh on empty resets this detail query only and reaches ready', async () => {
  const source = sourceWith();
  jest.mocked(source.getStepsHistory).mockResolvedValueOnce({ status: 'empty' });
  const client = await renderDetail('steps', source);
  await screen.findByText('No health records yet');
  client.setQueryData(['health', 'today'], 'summary data');

  await fireEvent.press(screen.getByRole('button', { name: 'Refresh' }));

  expect(await screen.findByText('8,319')).toBeOnTheScreen();
  expect(source.getStepsHistory).toHaveBeenCalledTimes(2);
  expect(client.getQueryData(['health', 'today'])).toBe('summary data');
});

test('AC 5 Allow access requests permissions, drops all health data and reaches ready', async () => {
  const source = new FakeSource({ scenario: 'permissionDenied' });
  const request = jest.spyOn(source, 'requestPermissions');
  const client = await renderDetail('steps', source);
  await screen.findByText('Allow access to see your data');
  expect(screen.queryByText(SETTINGS)).not.toBeOnTheScreen();
  client.setQueryData(['health', 'today'], 'summary data');
  client.setQueryData(['other'], 'other data');

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  expect(await screen.findByText('Last 7 days')).toBeOnTheScreen();
  expect(request).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(['health', 'today'])).toBeUndefined();
  expect(client.getQueryData(['other'])).toBe('other data');
});

test('AC 5 a rejected request reads again and returns to the denied view', async () => {
  const source = new FakeSource({ scenario: 'permissionDenied' });
  jest.spyOn(source, 'requestPermissions').mockRejectedValue(new Error('dismissed'));
  const read = jest.spyOn(source, 'getSleep');
  await renderDetail('sleep', source);
  await screen.findByText('Allow access to see your data');

  await fireEvent.press(screen.getByRole('button', { name: 'Allow access' }));

  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Allow access to see your data')).toBeOnTheScreen();
});

test('AC 5 the settings button calls openSettings once', async () => {
  const openSettings = jest.fn();
  const repository = Object.assign(new FakeSource({ scenario: 'permissionDenied' }), { openSettings });
  await renderDetail('heart-rate', repository);

  await fireEvent.press(await screen.findByRole('button', { name: SETTINGS }));

  expect(openSettings).toHaveBeenCalledTimes(1);
});

test('f1 u2 Detail: a refused settings open reads again and shows why', async () => {
  const error = new HealthSourceError('updateRequired');
  const source = new FakeSource();
  jest.spyOn(source, 'getHeartRate').mockResolvedValueOnce({ status: 'permissionDenied' }).mockRejectedValue(error);
  const openSettings = jest.fn().mockRejectedValue(error);
  const client = await renderDetail('heart-rate', Object.assign(source, { openSettings }));
  const button = await screen.findByRole('button', { name: SETTINGS });
  client.setQueryData(['health', 'today'], 'old data');

  await fireEvent.press(button);

  expect(await screen.findByText(error.message)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  expect(client.getQueryData(['health', 'today'])).toBeUndefined();
});

test.each([
  [/^Steps/, 'steps'],
  [/^Heart rate/, 'heart-rate'],
  [/^Sleep/, 'sleep'],
] as const)('AC 6 pressing the %s card pushes its detail', async (name, metric) => {
  await renderWith(<SummaryScreen />);

  await fireEvent.press(await screen.findByRole('button', { name }));

  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith({ pathname: '/detail/[metric]', params: { metric } });
});

test('AC 6 a card with no data still opens its detail', async () => {
  const source = new FakeSource();
  jest.spyOn(source, 'getTodaySummary').mockResolvedValue({
    status: 'ok',
    data: { date: '2026-12-02', steps: null, stepsWeek: [], heartRate: [], sleep: null },
  });
  await renderWith(<SummaryScreen />, source);

  for (const [, title] of TITLES) {
    await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${title}`) }));
  }

  expect(jest.mocked(router.push).mock.calls).toEqual(
    TITLES.map(([metric]) => [{ pathname: '/detail/[metric]', params: { metric } }]),
  );
});

test('AC 6 Back goes back', async () => {
  await renderDetail('steps');

  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

test('AC 6 Back replaces with the summary when there is no history', async () => {
  jest.mocked(router.canGoBack).mockReturnValue(false);
  await renderDetail('steps');

  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

  expect(router.replace).toHaveBeenCalledWith('/');
  expect(router.back).not.toHaveBeenCalled();
});

test.each(TITLES)('AC 7 the route renders the %s screen', async (metric, title) => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ metric });

  await renderWith(<DetailRoute />);

  expectHeader(title);
  expect(screen.queryByText(/^redirect:/)).not.toBeOnTheScreen();
});

test('AC 7 the route redirects an unknown metric', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ metric: 'weight' });

  await renderWith(<DetailRoute />);

  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeOnTheScreen();
});

test('AC 8 stepsScale rounds the highest count up to a multiple of 2000', () => {
  expect(stepsScale(WEEK)).toEqual({ max: 14000, ticks: [0, 7000, 14000] });
  expect(stepsScale(WEEK.map((day) => ({ ...day, count: 0 })))).toEqual({ max: 2000, ticks: [0, 1000, 2000] });
});

test('AC 8 heartRateScale pads to tens and never has a zero range', () => {
  expect(heartRateScale(SAMPLES)).toEqual({ min: 40, max: 110, ticks: [40, 75, 110] });
  expect(heartRateScale(samples(70))).toEqual({ min: 60, max: 80, ticks: [60, 70, 80] });
});

test('AC 8 the steps chart labels ticks and weekdays and accents today', async () => {
  await render(<StepsChart days={WEEK} today="2026-12-02" />);

  const tree = treeText();
  for (const label of ['0', '7k', '14k', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']) {
    expect(tree).toContain(`"content":"${label}"`);
  }
  const fill = (date: string) => screen.getByTestId(`steps-bar-${date}`).props.fill;
  expect(fill('2026-12-01')).toEqual(fill('2026-11-26'));
  expect(fill('2026-12-02')).not.toEqual(fill('2026-12-01'));
  expect(fill('2026-12-02').payload).toBe(processed(Colors.light.accent));
});

test('AC 8 the steps chart renders one day', async () => {
  await render(<StepsChart days={[{ date: '2026-12-02', count: 0 }]} today="2026-12-02" />);

  expect(screen.getByRole('image', { name: 'Steps per day, last 7 days' })).toBeOnTheScreen();
  expect(treeText()).not.toContain('NaN');
});

test('AC 8 the heart rate chart draws one sample as a dot', async () => {
  await render(<HeartRateChart samples={samples(64)} />);

  expect(screen.getByRole('image', { name: 'Heart rate samples, today' })).toBeOnTheScreen();
  expect(screen.getByTestId('heart-rate-dot')).toBeOnTheScreen();
  expect(screen.queryByTestId('heart-rate-line')).not.toBeOnTheScreen();
  expect(treeText()).not.toContain('NaN');
});

test('AC 8 the heart rate chart sorts by time and places x by time of day', async () => {
  await render(
    <HeartRateChart
      samples={[
        { time: at(12, 2, 18), bpm: 70 },
        { time: at(12, 2, 6), bpm: 70 },
      ]}
    />,
  );

  // x spans 10 to 310; 06:00 is 85 and 18:00 is 235. y for 70 in 60..80 is 78.
  expect(treeText()).toContain('M85 78 235 78');
  for (const label of ['00', '06', '12', '18', '24']) {
    expect(treeText()).toContain(`"content":"${label}"`);
  }
});
