import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import type { ReactElement } from 'react';
import { Platform, StyleSheet } from 'react-native';

import ConnectRoute from '@/app/connect';
import ImportingRoute from '@/app/importing';
import { StatusColors, useColors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import type { HealthAccess, HistoryType, PastData, RepositoryResult } from '@/shared/health/types';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import { setActiveScenario } from '@/shared/visual/scenario';

import { LaunchGate, resetLaunchGate } from '../../hooks/use-connect';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/'),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(usePathname).mockReturnValue('/');
  jest.replaceProperty(Platform, 'OS', 'android');
  resetLaunchGate();
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  setActiveScenario(null);
  jest.restoreAllMocks();
});

// Overrides sit on a real FakeSource, so new interface members never break the stub.
const repo = (over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource(), over);
const answering = (value: HealthAccess) => jest.fn(async () => value);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const labsStub = (): LabsRepository => ({ getReport: jest.fn(async () => ({ source: 'network' as const, report: FIXTURE, savedAt: '' })) });

async function mount(ui: ReactElement, repository: HealthRepository = repo(), labs: LabsRepository = labsStub()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const reset = jest.spyOn(client, 'resetQueries');
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={client}>
      <LabsRepositoryProvider repository={labs}>
        <HealthRepositoryProvider repository={repository}>{node}</HealthRepositoryProvider>
      </LabsRepositoryProvider>
    </QueryClientProvider>
  );
  const view = await render(wrap(ui));
  return { client, reset, view, rerender: (node: ReactElement) => view.rerender(wrap(node)) };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const flush = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 10)));
const navigations = () =>
  [router.push, router.replace, router.dismissTo].reduce((sum, fn) => sum + jest.mocked(fn).mock.calls.length, 0);

describe('AC 1 the intro', () => {
  test.each([
    ['android', 'Health Connect'],
    ['ios', 'Apple Health'],
  ] as const)('%s copy', async (os, source) => {
    jest.replaceProperty(Platform, 'OS', os);

    await mount(<ConnectRoute />);

    for (const text of [
      `STEP 1 OF 4 · ${source.toUpperCase()}`,
      "Your blood shows where you stand. Your days show where you're heading.",
      `Link ${source} so Volo can line up your steps, workouts, heart rate and sleep with your VOLO Scores, and build a weekly plan around the areas that need it.`,
      '01',
      `Read only. Volo never writes to ${source}.`,
      '02',
      'You choose each data type, and can change it any time.',
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(button(`Continue with ${source}`)).toBeEnabled();
    expect(button('Not now')).toBeOnTheScreen();
    expect(screen.getByLabelText('Step 1 of 4')).toBeOnTheScreen();
  });

  test('AC 1 intro copy and Continue opens Choose without a request', async () => {
    const requestAccess = jest.fn();
    await mount(<ConnectRoute />, repo({ requestAccess }));
    expect(screen.getByText("Your blood shows where you stand. Your days show where you're heading.")).toBeOnTheScreen();
    expect(screen.getByText('01')).toBeOnTheScreen();

    await press('Continue with Health Connect');

    expect(screen.getByText('What Volo will read')).toBeOnTheScreen();
    expect(requestAccess).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });

  test('?platform=ios forces the iOS copy in dev only', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    const dev = await mount(<ConnectRoute />);
    expect(button('Continue with Apple Health')).toBeOnTheScreen();
    await dev.view.unmount();

    jest.replaceProperty(globalThis as unknown as { __DEV__: boolean }, '__DEV__', false);
    await mount(<ConnectRoute />);
    expect(button('Continue with Health Connect')).toBeOnTheScreen();
  });

  test('AC 13 __DEV__ false ignores platform=ios', async () => {
    const dev = globalThis as unknown as { __DEV__: boolean };
    const was = dev.__DEV__;
    dev.__DEV__ = false;
    try {
      jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
      await mount(<ConnectRoute />);
      expect(button('Continue with Health Connect')).toBeOnTheScreen();
    } finally {
      dev.__DEV__ = was;
    }
  });
});

describe('AC 2 AC 3 connecting', () => {
  test('asks once, disables the button while pending, then goes to importing', async () => {
    const answer = deferred<HealthAccess>();
    const requestAccess = jest.fn(() => answer.promise);
    const { reset } = await mount(<ConnectRoute />, repo({ requestAccess }));

    await press('Continue with Health Connect');
    await press('Continue to Health Connect');
    expect(button('Continue to Health Connect')).toBeDisabled();
    await press('Continue to Health Connect');
    expect(requestAccess).toHaveBeenCalledTimes(1);
    expect(navigations()).toBe(0);

    await act(async () => answer.resolve({ status: 'granted', types: ['steps'], pastData: 'offered' }));

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(router.replace).toHaveBeenCalledWith('/importing');
    expect(navigations()).toBe(1);
  });

  test.each(['notInstalled', 'updateRequired', 'unsupported'] as const)(
    '%s resets and goes to the activity tab',
    async (status) => {
      const { reset } = await mount(<ConnectRoute />, repo({ requestAccess: answering({ status }) }));

      await press('Continue with Health Connect');
      await press('Continue to Health Connect');

      await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/activity'));
      expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
      expect(navigations()).toBe(1);
    },
  );
});

describe('AC 4 AC 8 AC 11 leaving the intro', () => {
  test('Not now goes to activity without asking', async () => {
    const requestAccess = jest.fn();
    await mount(<ConnectRoute />, repo({ requestAccess }));

    await press('Not now');

    expect(router.dismissTo).toHaveBeenCalledWith('/activity');
    expect(requestAccess).not.toHaveBeenCalled();
    expect(navigations()).toBe(1);
  });

  test('AC 11 Not now on Choose goes to /activity with no request', async () => {
    const requestAccess = jest.fn();
    await mount(<ConnectRoute />, repo({ requestAccess }));
    await press('Continue with Health Connect');

    await press('Not now');

    expect(router.dismissTo).toHaveBeenCalledWith('/activity');
    expect(requestAccess).not.toHaveBeenCalled();
    expect(navigations()).toBe(1);
  });

  test('an answer after Not now never navigates', async () => {
    const answer = deferred<HealthAccess>();
    const { reset } = await mount(<ConnectRoute />, repo({ requestAccess: () => answer.promise }));
    await press('Continue with Health Connect');
    await press('Continue to Health Connect');

    await press('Not now');
    await act(async () => answer.resolve({ status: 'granted', types: ['steps'], pastData: 'offered' }));

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('an answer after unmount never navigates', async () => {
    const answer = deferred<HealthAccess>();
    const { reset, view } = await mount(<ConnectRoute />, repo({ requestAccess: () => answer.promise }));
    await press('Continue with Health Connect');
    await press('Continue to Health Connect');

    await view.unmount();
    await act(async () => answer.resolve({ status: 'granted', types: ['steps'], pastData: 'offered' }));

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(0);
  });
});

type Count = RepositoryResult<number>;

function heldCounts() {
  const held = new Map<HistoryType, ReturnType<typeof deferred<Count>>>();
  const getHistoryCount = jest.fn((type: HistoryType) => {
    const answer = deferred<Count>();
    held.set(type, answer);
    return answer.promise;
  });
  const started = () => getHistoryCount.mock.calls.map(([type]) => type);
  const answer = (type: HistoryType, value: Count) => act(async () => held.get(type)!.resolve(value));
  const fail = (type: HistoryType) => act(async () => held.get(type)!.reject(new Error('MARKER')));
  return { getHistoryCount, started, answer, fail };
}

const ok = (data: number): Count => ({ status: 'ok', data });

function row(id: HistoryType) {
  const view = screen.getByTestId(`import-${id}`);
  const texts = view.queryAll((node) => node.type === 'Text').map((node) => node.props.children);
  const bar = StyleSheet.flatten(screen.getByTestId(`bar-${id}`).props.style);
  return { texts, width: bar.width, color: bar.backgroundColor };
}

describe('AC 5 AC 6 importing', () => {
  test('shows the step, the five rows in order, and reads two at a time', async () => {
    const counts = heldCounts();
    await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    for (const text of [
      'STEP 3 OF 4 · IMPORTING',
      'Reading your history',
      "This runs on your phone. You can leave this screen; we'll finish in the background.",
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(screen.getByLabelText('Step 3 of 4')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^import-/).map((view) => view.props.testID)).toEqual(
      ['steps', 'workouts', 'heartRate', 'sleep', 'vo2Max'].map((id) => `import-${id}`),
    );
    expect(counts.started()).toEqual(['steps', 'workouts']);
    expect(row('steps').texts).toEqual(['Steps', 'READING…']);
    expect(row('heartRate').texts).toEqual(['Heart rate', 'QUEUED']);
    expect(row('heartRate').width).toBe('0%');

    await counts.answer('workouts', ok(11));
    expect(counts.started()).toEqual(['steps', 'workouts', 'heartRate']);
    await counts.answer('steps', ok(30));
    expect(counts.started()).toEqual(['steps', 'workouts', 'heartRate', 'sleep']);

    const colors = useColors();
    expect(row('steps')).toEqual({ texts: ['Steps', '30 DAYS'], width: '100%', color: StatusColors.excellent });
    expect(row('workouts').texts).toEqual(['Workouts', '11 SESSIONS']);
    expect(row('heartRate')).toEqual({ texts: ['Heart rate', 'READING…'], width: '64%', color: colors.accent });
    expect(row('sleep')).toMatchObject({ texts: ['Sleep', 'READING…'], width: '30%' });
    expect(row('vo2Max').texts).toEqual(['VO₂ max', 'QUEUED']);
    expect(navigations()).toBe(0);
  });

  test('u9 AC 1 finished rows, then one reset and one replace with Done', async () => {
    const counts = heldCounts();
    const requestPastData = jest.fn();
    const { reset } = await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount, requestPastData }));
    await flush();

    await counts.answer('steps', ok(12));
    await counts.answer('workouts', ok(3));
    await counts.answer('heartRate', ok(28));
    await counts.answer('sleep', ok(27));
    expect(row('heartRate').texts).toEqual(['Heart rate', '28 DAYS']);
    expect(row('sleep').texts).toEqual(['Sleep', '27 NIGHTS']);
    expect(row('vo2Max')).toMatchObject({ texts: ['VO₂ max', 'READING…'], width: '50%' });
    expect(reset).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);

    await counts.answer('vo2Max', ok(1));

    expect(row('vo2Max').texts).toEqual(['VO₂ max', '1 VALUE']);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(router.replace).toHaveBeenCalledWith('/connected');
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(navigations()).toBe(1);
    expect(requestPastData).not.toHaveBeenCalled();
  });

  test('AC 6 a count of one is singular', async () => {
    const counts = heldCounts();
    await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    await counts.answer('steps', ok(1));
    await counts.answer('workouts', ok(1));
    await counts.answer('heartRate', ok(1));
    await counts.answer('sleep', ok(1));

    expect(row('steps').texts).toEqual(['Steps', '1 DAY']);
    expect(row('workouts').texts).toEqual(['Workouts', '1 SESSION']);
    expect(row('heartRate').texts).toEqual(['Heart rate', '1 DAY']);
    expect(row('sleep').texts).toEqual(['Sleep', '1 NIGHT']);
  });

  test('AC 16 rows without data are muted and empty, and one failure stops nothing', async () => {
    const counts = heldCounts();
    await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    await counts.fail('steps');
    await counts.answer('workouts', { status: 'empty' });
    await counts.answer('heartRate', { status: 'permissionDenied' });

    const muted = useColors().muted;
    expect(row('steps')).toMatchObject({ texts: ['Steps', 'NOT READ'], width: '0%' });
    expect(row('workouts')).toMatchObject({ texts: ['Workouts', 'NO DATA'], width: '0%' });
    expect(row('heartRate')).toMatchObject({ texts: ['Heart rate', 'NOT SHARED'], width: '0%' });
    expect(StyleSheet.flatten(screen.getByText('NO DATA').props.style).color).toBe(muted);
    expect(screen.queryByText(/MARKER/)).toBeNull();
    expect(counts.started()).toEqual(['steps', 'workouts', 'heartRate', 'sleep', 'vo2Max']);

    await counts.answer('sleep', ok(2));
    await counts.answer('vo2Max', { status: 'empty' });
    expect(router.replace).toHaveBeenCalledWith('/connected');
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(navigations()).toBe(1);
  });
});

describe('AC 4 AC 8 leaving the import', () => {
  test.each([
    ['Continue in background', '/'],
    ['Not now', '/activity'],
  ])('%s leaves at once and late reads never navigate', async (name, to) => {
    const counts = heldCounts();
    const requestAccess = jest.fn();
    const requestPastData = jest.fn();
    const { reset } = await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount, requestAccess, requestPastData }));
    await flush();

    await press(name);
    expect(router.dismissTo).toHaveBeenCalledWith(to);

    for (const type of ['steps', 'workouts', 'heartRate', 'sleep', 'vo2Max'] as const) await counts.answer(type, ok(1));

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(1);
    expect(requestAccess).not.toHaveBeenCalled();
    expect(requestPastData).not.toHaveBeenCalled();
  });

  test('reads that finish after unmount never navigate', async () => {
    const counts = heldCounts();
    const { view } = await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    await view.unmount();
    for (const type of ['steps', 'workouts', 'heartRate', 'sleep', 'vo2Max'] as const) await counts.answer(type, ok(1));

    expect(navigations()).toBe(0);
  });

  test('an access answer after leaving never navigates', async () => {
    const answer = deferred<HealthAccess>();
    await mount(<ImportingRoute />, repo({ getAccess: () => answer.promise }));

    await press('Continue in background');
    await act(async () => answer.resolve({ status: 'denied' }));

    expect(navigations()).toBe(1);
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });
});

describe('u8 AC 12 importing copy by platform', () => {
  test('AC 12 iOS importing copy', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    const counts = heldCounts();
    await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    expect(
      screen.getByText('This runs on your iPhone. Keep Volo open to finish faster.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continue in background' })).toBeNull();

    await press('Explore while it finishes');

    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(navigations()).toBe(1);
  });

  test('AC 12 Android unchanged', async () => {
    const counts = heldCounts();
    await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    expect(screen.getByText("This runs on your phone. You can leave this screen; we'll finish in the background.")).toBeOnTheScreen();
    expect(button('Continue in background')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Explore while it finishes' })).toBeNull();
  });

  test('AC 12 a release build ignores platform=ios', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    jest.replaceProperty(globalThis as unknown as { __DEV__: boolean }, '__DEV__', false);
    const counts = heldCounts();
    await mount(<ImportingRoute />, repo({ getHistoryCount: counts.getHistoryCount }));
    await flush();

    expect(button('Continue in background')).toBeOnTheScreen();
  });
});

describe('AC 9 importing without access', () => {
  test.each<[string, () => Promise<HealthAccess>]>([
    ['denied', async () => ({ status: 'denied' })],
    ['not installed', async () => ({ status: 'notInstalled' })],
    ['a failed check', () => Promise.reject(new Error('MARKER'))],
  ])('%s goes to activity and starts no read', async (_name, getAccess) => {
    const getHistoryCount = jest.fn();
    const requestPastData = jest.fn();
    await mount(<ImportingRoute />, repo({ getAccess, getHistoryCount, requestPastData }));

    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/activity'));
    expect(getHistoryCount).not.toHaveBeenCalled();
    expect(requestPastData).not.toHaveBeenCalled();
    expect(navigations()).toBe(1);
    expect(screen.queryByText(/MARKER/)).toBeNull();
  });
});

describe('u9 AC 3 the import count window', () => {
  const first = FIXTURE.tests[0].drawnOn;
  const types = ['steps', 'workouts', 'heartRate', 'sleep', 'vo2Max'];
  const counting = () => jest.fn(async (): Promise<Count> => ok(1));
  const access = (pastData: PastData) => answering({ status: 'granted', types: ['steps'], pastData });
  const sinces = (read: ReturnType<typeof counting>) =>
    (read.mock.calls as unknown as [string, { since?: string }?][]).map(([type, options]) => [type, options?.since]);

  test.each<[string, PastData, string | undefined]>([
    ['ios', 'notOffered', first],
    ['android', 'requested', first],
    ['android', 'offered', undefined],
    ['android', 'notOffered', undefined],
  ])('%s %s passes since %s', async (os, pastData, since) => {
    jest.replaceProperty(Platform, 'OS', os as 'ios');
    const getHistoryCount = counting();
    const requestPastData = jest.fn();
    const labs = labsStub();

    await mount(<ImportingRoute />, repo({ getAccess: access(pastData), getHistoryCount, requestPastData }), labs);
    await flush();

    expect(sinces(getHistoryCount)).toEqual(types.map((type) => [type, since]));
    expect(labs.getReport).toHaveBeenCalledTimes(since ? 1 : 0);
    expect(router.replace).toHaveBeenCalledWith('/connected');
    expect(navigations()).toBe(1);
    expect(requestPastData).not.toHaveBeenCalled();
  });

  test('a rejected report counts without since and still finishes', async () => {
    const getHistoryCount = counting();
    const labs: LabsRepository = { getReport: () => Promise.reject(new Error('MARKER')) };

    await mount(<ImportingRoute />, repo({ getAccess: access('requested'), getHistoryCount }), labs);
    await flush();

    expect(sinces(getHistoryCount)).toEqual(types.map((type) => [type, undefined]));
    expect(router.replace).toHaveBeenCalledWith('/connected');
    expect(screen.queryByText(/MARKER/)).toBeNull();
  });

  test('AC 1 a dev ?platform=ios is carried over to Done', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    const getHistoryCount = counting();

    await mount(<ImportingRoute />, repo({ getHistoryCount }));
    await flush();

    expect(sinces(getHistoryCount)).toEqual(types.map((type) => [type, first]));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/connected', params: { platform: 'ios' } });
    expect(navigations()).toBe(1);
  });

  test('AC 2 leaving while the report is pending never reaches Done', async () => {
    const answer = deferred<Awaited<ReturnType<LabsRepository['getReport']>>>();
    jest.replaceProperty(Platform, 'OS', 'ios');

    await mount(<ImportingRoute />, repo(), { getReport: () => answer.promise });
    await press('Explore while it finishes');
    await act(async () => answer.resolve({ source: 'network', report: FIXTURE, savedAt: '' }));
    await flush();

    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(navigations()).toBe(1);
  });
});

describe('AC 13 first launch', () => {
  test.each(['denied', 'notInstalled', 'updateRequired'] as const)('%s on Today opens /connect once', async (status) => {
    const repository = repo({ getAccess: answering({ status }) });
    const first = await mount(<LaunchGate />, repository);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/connect'));
    await first.view.unmount();
    await mount(<LaunchGate />, repository);
    await flush();

    expect(navigations()).toBe(1);
  });

  test.each<[string, () => Promise<HealthAccess>]>([
    ['granted', async () => ({ status: 'granted', types: ['steps'], pastData: 'offered' })],
    ['unsupported', async () => ({ status: 'unsupported' })],
    ['a failed check', () => Promise.reject(new Error('MARKER'))],
  ])('%s never redirects', async (_name, getAccess) => {
    await mount(<LaunchGate />, repo({ getAccess }));
    await flush();

    expect(navigations()).toBe(0);
  });

  test('another first path never redirects, even after reaching Today', async () => {
    jest.mocked(usePathname).mockReturnValue('/activity');
    const getAccess = jest.fn(answering({ status: 'denied' }));
    const { rerender } = await mount(<LaunchGate />, repo({ getAccess }));

    jest.mocked(usePathname).mockReturnValue('/');
    await rerender(<LaunchGate />);
    await flush();

    expect(getAccess).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });

  test('a user who left Today before the answer is not pulled back', async () => {
    const answer = deferred<HealthAccess>();
    const { rerender } = await mount(<LaunchGate />, repo({ getAccess: () => answer.promise }));

    jest.mocked(usePathname).mockReturnValue('/labs');
    await rerender(<LaunchGate />);
    await act(async () => answer.resolve({ status: 'denied' }));
    await flush();

    expect(navigations()).toBe(0);
  });

  test('a dev visual scenario never redirects', async () => {
    setActiveScenario({ route: '/', flags: { network: 'online', health: 'permissionDenied' } });
    await mount(<LaunchGate />, repo());
    await flush();

    expect(navigations()).toBe(0);
  });
});
