import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Platform, StyleSheet } from 'react-native';

import ConnectedRoute from '@/app/connected';
import { StatusColors, useColors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import type { CountType, HealthAccess, PastData, RepositoryResult } from '@/shared/health/types';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LABS_QUERY_KEY, LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import type { LabsReport } from '@/shared/labs/types';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/connected'),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.replaceProperty(Platform, 'OS', 'android');
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  jest.restoreAllMocks();
});

const FIRST = FIXTURE.tests[0].drawnOn;
const NEUTRAL = 'Your first insight arrives after a week of data.';
const OR_PAST = 'Your first insight arrives after a week of data, or right away if you allow past data.';
const CARD_BODY = 'Health Connect shares the last 30 days unless you allow past data.';
const TYPES = ['steps', 'workouts', 'heartRate', 'sleep'] as const;

const labsOf = (report: LabsReport = FIXTURE): LabsRepository => ({
  getReport: jest.fn(async () => ({ source: 'network' as const, report, savedAt: '' })),
});
const noLabs = (): LabsRepository => ({ getReport: jest.fn(() => Promise.reject(new Error('MARKER'))) });

const repo = (over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource(), over);
const granted = (pastData: PastData): HealthAccess => ({ status: 'granted', types: ['steps'], pastData });
const withPast = (pastData: PastData, over: Partial<HealthRepository> = {}) =>
  repo({ getAccess: async () => granted(pastData), ...over });

// A "real" source: the same answers, but not a FakeSource instance.
const real = (source: HealthRepository): HealthRepository => ({
  getAccess: () => source.getAccess(),
  requestAccess: (types) => source.requestAccess(types),
  requestPastData: () => source.requestPastData(),
  disconnect: () => source.disconnect(),
  getWeek: (options) => source.getWeek(options),
  getHistoryCount: (type, options) => source.getHistoryCount(type, options),
  openSettings: () => source.openSettings(),
  getLastDataDate: () => source.getLastDataDate(),
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function mount(repository: HealthRepository = repo(), labs: LabsRepository = labsOf()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const view = await render(
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={labs}>
        <HealthRepositoryProvider repository={repository}>
          <ConnectedRoute />
        </HealthRepositoryProvider>
      </LabsRepositoryProvider>
    </QueryClientProvider>,
  );
  await flush();
  return { client, invalidate, view };
}

const flush = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 10)));
// One flush does not cover chained queries: wait on the settled state, not on time.
const labsSettled = async (client: QueryClient) => {
  await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.status).toMatch(/success|error/));
  await flush();
};
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const navigations = () =>
  [router.push, router.replace, router.dismissTo].reduce((sum, fn) => sum + jest.mocked(fn).mock.calls.length, 0);
const tile = (id: string) =>
  screen
    .getByTestId(`done-${id}`)
    .queryAll((node) => node.type === 'Text')
    .map((node) => node.props.children);
const tiles = () => TYPES.map(tile);
const sinces = (read: jest.Mock) => read.mock.calls.map(([type, options]) => [type, options?.since]);
const allSince = (since: string | undefined) => TYPES.map((type) => [type, since]);
const counting = () => jest.fn(async (): Promise<RepositoryResult<number>> => ({ status: 'ok', data: 5 }));

describe('AC 4 the screen', () => {
  test.each([
    ['android', 'Health Connect'],
    ['ios', 'Apple Health'],
  ])('%s header, step label, title and four tiles', async (os, source) => {
    jest.replaceProperty(Platform, 'OS', os as 'ios');

    await mount();

    expect(screen.getByLabelText('Step 4 of 4')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    expect(StyleSheet.flatten(screen.getByText('STEP 4 OF 4 · CONNECTED').props.style).color).toBe(StatusColors.excellent);
    expect(screen.getByRole('header', { name: `${source} is connected` })).toBeOnTheScreen();
    await waitFor(() =>
      expect(tiles()).toEqual([
        ['STEPS', '30', 'days'],
        ['WORKOUTS', '11'],
        ['HEART RATE', '30', 'days'],
        ['SLEEP', '27', 'nights'],
      ]),
    );
  });

  test('a count of one is singular', async () => {
    await mount(repo({ getHistoryCount: async () => ({ status: 'ok', data: 1 }) }));

    await waitFor(() =>
      expect(tiles()).toEqual([
        ['STEPS', '1', 'day'],
        ['WORKOUTS', '1'],
        ['HEART RATE', '1', 'day'],
        ['SLEEP', '1', 'night'],
      ]),
    );
  });

  test('reading, then each missing form, and one failure blanks nothing', async () => {
    const held = new Map<CountType, ReturnType<typeof deferred<RepositoryResult<number>>>>();
    const getHistoryCount = (type: CountType) => {
      const answer = deferred<RepositoryResult<number>>();
      held.set(type, answer);
      return answer.promise;
    };
    await mount(repo({ getHistoryCount }));
    await waitFor(() => expect(held.size).toBe(4));
    expect(tiles()).toEqual([
      ['STEPS', '…'],
      ['WORKOUTS', '…'],
      ['HEART RATE', '…'],
      ['SLEEP', '…'],
    ]);

    await act(async () => held.get('steps')!.reject(new Error('MARKER')));
    await act(async () => held.get('workouts')!.resolve({ status: 'empty' }));
    await act(async () => held.get('heartRate')!.resolve({ status: 'permissionDenied' }));
    await act(async () => held.get('sleep')!.resolve({ status: 'ok', data: 27 }));
    await flush();

    await waitFor(() =>
      expect(tiles()).toEqual([
        ['STEPS', 'Not read'],
        ['WORKOUTS', 'No data'],
        ['HEART RATE', 'Not shared'],
        ['SLEEP', '27', 'nights'],
      ]),
    );
    expect(StyleSheet.flatten(screen.getByText('No data').props.style)).toMatchObject({ fontSize: 13, color: useColors().muted });
    expect(screen.queryByText(/MARKER/)).toBeNull();
  });
});

describe('AC 5 without access', () => {
  test.each<[string, () => Promise<HealthAccess>]>([
    ['denied', async () => ({ status: 'denied' })],
    ['not installed', async () => ({ status: 'notInstalled' })],
    ['a failed check', () => Promise.reject(new Error('MARKER'))],
  ])('%s goes to activity and reads no count', async (_name, getAccess) => {
    const getHistoryCount = jest.fn();
    const requestPastData = jest.fn();

    await mount(repo({ getAccess, getHistoryCount, requestPastData }));

    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/activity'));
    expect(navigations()).toBe(1);
    expect(getHistoryCount).not.toHaveBeenCalled();
    expect(requestPastData).not.toHaveBeenCalled();
    expect(screen.queryByText(/MARKER/)).toBeNull();
    expect(screen.queryByText('STEP 4 OF 4 · CONNECTED')).toBeNull();
  });
});

test('a failed re-read keeps Done', async () => {
  const getAccess = jest.fn(async () => granted('offered'));
  const { client } = await mount(repo({ getAccess }));
  getAccess.mockImplementation(() => Promise.reject(new Error('MARKER')));

  await act(() => client.refetchQueries({ queryKey: ['health', 'doneAccess'] }));
  await flush();

  expect(client.getQueryState(['health', 'doneAccess'])?.status).toBe('error');
  expect(screen.getByText('STEP 4 OF 4 · CONNECTED')).toBeOnTheScreen();
  expect(navigations()).toBe(0);
});

describe('AC 6 the past data card', () => {
  test('shows on Android while offered', async () => {
    await mount(withPast('offered'));

    expect(screen.getByText('Bring in older history')).toBeOnTheScreen();
    expect(button('Allow past data')).toBeEnabled();
  });

  test.each<[string, string, PastData]>([
    ['ios offered', 'ios', 'offered'],
    ['ios notOffered', 'ios', 'notOffered'],
    ['android notOffered', 'android', 'notOffered'],
    ['android requested', 'android', 'requested'],
  ])('is absent: %s', async (_name, os, pastData) => {
    jest.replaceProperty(Platform, 'OS', os as 'ios');

    await mount(withPast(pastData));

    expect(screen.getByText('STEP 4 OF 4 · CONNECTED')).toBeOnTheScreen();
    expect(screen.queryByText('Bring in older history')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Allow past data' })).toBeNull();
  });

  test('nothing shows while access is unknown', async () => {
    const getHistoryCount = jest.fn();

    await mount(repo({ getAccess: () => new Promise(() => {}), getHistoryCount }));

    expect(screen.queryByText('Bring in older history')).toBeNull();
    expect(screen.queryByText('STEP 4 OF 4 · CONNECTED')).toBeNull();
    expect(getHistoryCount).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });

  test('a dev ?platform=ios hides the card and counts from the first test', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    const getHistoryCount = counting();

    await mount(withPast('offered', { getHistoryCount }));

    expect(screen.getByRole('header', { name: 'Apple Health is connected' })).toBeOnTheScreen();
    expect(screen.queryByText('Bring in older history')).toBeNull();
    await waitFor(() => expect(sinces(getHistoryCount)).toEqual(allSince(FIRST)));
  });
});

describe('AC 3 AC 13 the count window', () => {
  test.each<[string, PastData, string | undefined]>([
    ['ios', 'notOffered', '2026-02-01'],
    ['android', 'requested', '2026-02-01'],
    ['android', 'offered', undefined],
    ['android', 'notOffered', undefined],
  ])('%s %s passes since %s', async (os, pastData, since) => {
    jest.replaceProperty(Platform, 'OS', os as 'ios');
    const getHistoryCount = counting();
    const report = { ...FIXTURE, tests: [{ ...FIXTURE.tests[0], drawnOn: '2026-02-01' }, ...FIXTURE.tests.slice(1)] };

    await mount(withPast(pastData, { getHistoryCount }), labsOf(report));

    await waitFor(() => expect(sinces(getHistoryCount)).toEqual(allSince(since)));
  });

  test.each<[string, PastData]>([
    ['ios', 'notOffered'],
    ['android', 'requested'],
  ])('%s %s with a rejected report still counts, without since', async (os, pastData) => {
    jest.replaceProperty(Platform, 'OS', os as 'ios');
    const getHistoryCount = counting();

    await mount(withPast(pastData, { getHistoryCount }), noLabs());

    await waitFor(() => expect(tile('steps')).toEqual(['STEPS', '5', 'days']));
    expect(sinces(getHistoryCount)).toEqual(allSince(undefined));
    await press('See my plan');
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  test('Android while offered does not wait for the report to count', async () => {
    const getHistoryCount = counting();

    await mount(withPast('offered', { getHistoryCount }), { getReport: () => new Promise(() => {}) });

    await waitFor(() => expect(sinces(getHistoryCount)).toEqual(allSince(undefined)));
  });
});

describe('AC 7 allowing past data', () => {
  test('asks once, disables while pending, then hides the card and counts again from the first test', async () => {
    const source = new FakeSource();
    const gate = deferred<void>();
    const ask = source.requestPastData.bind(source);
    const requestPastData = jest.fn(async () => {
      await gate.promise;
      return ask();
    });
    const read = source.getHistoryCount.bind(source);
    const getHistoryCount = jest.fn(read);
    const { invalidate } = await mount(Object.assign(source, { requestPastData, getHistoryCount }));
    getHistoryCount.mockClear();

    await press('Allow past data');
    expect(button('Allow past data')).toBeDisabled();
    await press('Allow past data');
    expect(requestPastData).toHaveBeenCalledTimes(1);

    await act(async () => gate.resolve());
    expect(screen.getByText('STEP 4 OF 4 · CONNECTED')).toBeOnTheScreen();
    await flush();

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['health'] });
    await waitFor(() => expect(screen.queryByText('Bring in older history')).toBeNull());
    await waitFor(() => expect(sinces(getHistoryCount).filter(([, since]) => since === FIRST)).toEqual(allSince(FIRST)));
    await waitFor(() => expect(tile('sleep')).toEqual(['SLEEP', '27', 'nights']));
    expect(navigations()).toBe(0);
  });

  test('a failure shows the line, keeps the card, and a second press retries', async () => {
    const requestPastData = jest.fn(() => Promise.reject(new Error('MARKER')));
    await mount(withPast('offered', { requestPastData }));
    expect(screen.queryByText("Couldn't open Health Connect. Try again.")).toBeNull();

    await press('Allow past data');
    await flush();

    expect(screen.getByText("Couldn't open Health Connect. Try again.")).toBeOnTheScreen();
    expect(button('Allow past data')).toBeEnabled();
    expect(requestPastData).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/MARKER/)).toBeNull();

    await press('Allow past data');
    await flush();

    expect(requestPastData).toHaveBeenCalledTimes(2);
    expect(navigations()).toBe(0);
  });

  test.each(['resolve', 'reject'] as const)('a late %s never navigates', async (outcome) => {
    const answer = deferred<HealthAccess>();
    await mount(withPast('offered', { requestPastData: () => answer.promise }));
    await press('Allow past data');

    await press('See my plan');
    await act(async () =>
      outcome === 'resolve' ? answer.resolve({ status: 'denied' }) : answer.reject(new Error('MARKER')),
    );
    await flush();

    expect(navigations()).toBe(1);
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });
});

describe('AC 8 the month', () => {
  test('names the month of the first test', async () => {
    const { client } = await mount(withPast('offered'));
    await labsSettled(client);

    expect(screen.getByText(`${CARD_BODY} Your earlier tests go back to February.`)).toBeOnTheScreen();
  });

  test('is absent without a report', async () => {
    const { client } = await mount(withPast('offered'), noLabs());
    await labsSettled(client);

    expect(screen.getByText(CARD_BODY)).toBeOnTheScreen();
    expect(screen.queryByText(/MARKER/)).toBeNull();
  });
});

describe('AC 9 the insight', () => {
  const C5 = FIXTURE.summary.firstInsight;

  test.each<[string, string, PastData, 'fake' | 'real', boolean, string]>([
    ['fake ios', 'ios', 'notOffered', 'fake', true, C5],
    ['fake android requested', 'android', 'requested', 'fake', true, C5],
    ['fake android offered', 'android', 'offered', 'fake', true, OR_PAST],
    ['fake android notOffered', 'android', 'notOffered', 'fake', true, NEUTRAL],
    ['fake ios without a report', 'ios', 'notOffered', 'fake', false, NEUTRAL],
    ['fake android requested without a report', 'android', 'requested', 'fake', false, NEUTRAL],
    ['real ios', 'ios', 'notOffered', 'real', true, NEUTRAL],
    ['real android requested', 'android', 'requested', 'real', true, NEUTRAL],
    ['real android offered', 'android', 'offered', 'real', true, OR_PAST],
  ])('%s', async (_name, os, pastData, kind, report, text) => {
    jest.replaceProperty(Platform, 'OS', os as 'ios');
    const fake = withPast(pastData);

    const { client } = await mount(kind === 'fake' ? fake : real(fake), report ? labsOf() : noLabs());
    await labsSettled(client);

    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.getAllByText(/first insight/i)).toHaveLength(1);
  });
});

describe('AC 10 AC 14 leaving', () => {
  test('See my plan goes to Today once and requests nothing', async () => {
    const requestPastData = jest.fn();
    const requestAccess = jest.fn();
    await mount(repo({ requestPastData, requestAccess }));
    expect(requestPastData).not.toHaveBeenCalled();

    await press('See my plan');
    await press('See my plan');

    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(navigations()).toBe(1);
    expect(requestPastData).not.toHaveBeenCalled();
    expect(requestAccess).not.toHaveBeenCalled();
  });
});
