import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactElement } from 'react';
import { AppState, Platform, StyleSheet, type AppStateStatus } from 'react-native';

import ConnectRoute from '@/app/connect';
import { useColors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { HEALTH_DATA_TYPES, type HealthAccess } from '@/shared/health/types';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/connect'),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const clients: QueryClient[] = [];
const appStateHandlers = new Set<(state: AppStateStatus) => void>();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    const listener = handler as (state: AppStateStatus) => void;
    appStateHandlers.add(listener);
    return { remove: () => void appStateHandlers.delete(listener) } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  appStateHandlers.clear();
  jest.restoreAllMocks();
});

const repo = (over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource(), over);
const granted: HealthAccess = { status: 'granted', types: ['steps'], pastData: 'offered' };
const denied: HealthAccess = { status: 'denied' };
const rejected = (): Promise<HealthAccess> => Promise.reject(new Error('MARKER'));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function mount(ui: ReactElement, repository: HealthRepository = repo()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const reset = jest.spyOn(client, 'resetQueries');
  const view = await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>{ui}</HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return { reset, view };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const navigations = () =>
  [router.push, router.replace, router.dismissTo].reduce((sum, fn) => sum + jest.mocked(fn).mock.calls.length, 0);

const emit = (state: AppStateStatus) => act(async () => appStateHandlers.forEach((handler) => handler(state)));

async function decline(repository: HealthRepository, source = 'Health Connect') {
  const mounted = await mount(<ConnectRoute />, repository);
  await press(`Continue with ${source}`);
  await press(`Continue to ${source}`);
  await screen.findByText('NOT CONNECTED');
  return mounted;
}

describe('AC 6 the answer that declines', () => {
  test('AC 6 denied shows Declined and resets health', async () => {
    const { reset } = await decline(repo({ requestAccess: jest.fn(async () => denied) }));

    expect(screen.getByText("That's fine. Your scores still work.")).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByText('NOT CONNECTED').props.style).color).toBe(useColors().warn);
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(0);
    expect(screen.getByRole('image', { name: 'Step 2 of 4' })).toBeOnTheScreen();
  });

  test('AC 6 rejection shows Declined, no MARKER', async () => {
    const { reset } = await decline(repo({ requestAccess: jest.fn(rejected) }));

    expect(screen.queryByText(/MARKER/)).toBeNull();
    expect(screen.queryByText(/Couldn't open/)).toBeNull();
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(0);
  });
});

describe('AC 7 AC 8 Android declined', () => {
  test('AC 7 Android copy and buttons', async () => {
    await decline(repo({ requestAccess: jest.fn(async () => denied) }));

    for (const text of [
      'NOT CONNECTED',
      "That's fine. Your scores still work.",
      "VOLO Scores come from your blood. Without Health Connect, you won't get a weekly plan or see how your activity lines up with your results.",
      'If Android stops asking, turn Volo on in Health Connect settings.',
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    for (const name of ['Try again', 'Open Health Connect settings', 'Continue without it']) {
      expect(button(name)).toBeEnabled();
    }
    expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
  });

  test.each<[string, () => Promise<HealthAccess>]>([
    ['denied', async () => denied],
    ['a rejection', rejected],
  ])('AC 8 retry after %s reaches importing', async (_name, first) => {
    const requestAccess = jest.fn(first);
    await decline(repo({ requestAccess }));

    await press('Try again');
    expect(button('Continue to Health Connect')).toBeEnabled();
    requestAccess.mockImplementation(async () => granted);
    await press('Continue to Health Connect');

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/importing'));
    expect(requestAccess).toHaveBeenCalledTimes(2);
    expect(requestAccess).toHaveBeenLastCalledWith([...HEALTH_DATA_TYPES]);
    expect(navigations()).toBe(1);
  });

  test('try again keeps selection', async () => {
    const requestAccess = jest.fn(async () => denied);
    await mount(<ConnectRoute />, repo({ requestAccess }));
    await press('Continue with Health Connect');
    await fireEvent.press(screen.getByRole('switch', { name: 'Sleep' }));
    await press('Continue to Health Connect');
    await screen.findByText('NOT CONNECTED');

    await press('Try again');

    expect(screen.getByRole('switch', { name: 'Sleep' })).not.toBeChecked();
    expect(screen.getByText('5 OF 6 TYPES · READ ONLY')).toBeOnTheScreen();
    await press('Continue to Health Connect');
    await screen.findByText('NOT CONNECTED');
    expect(requestAccess).toHaveBeenLastCalledWith(HEALTH_DATA_TYPES.filter((type) => type !== 'sleep'));
  });

  test('AC 7 open settings calls openSettings once, stays', async () => {
    const openSettings = jest.fn(async () => {});
    await decline(repo({ requestAccess: jest.fn(async () => denied), openSettings }));

    await press('Open Health Connect settings');

    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByText('NOT CONNECTED')).toBeOnTheScreen();
    expect(navigations()).toBe(0);
  });

  test('settings rejection is swallowed', async () => {
    const openSettings = jest.fn((): Promise<void> => Promise.reject(new Error('MARKER')));
    await decline(repo({ requestAccess: jest.fn(async () => denied), openSettings }));

    await press('Open Health Connect settings');
    await act(async () => {});

    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByText('NOT CONNECTED')).toBeOnTheScreen();
    expect(screen.queryByText(/MARKER/)).toBeNull();
    expect(navigations()).toBe(0);
  });

  test('AC 7 continue without it goes to Today', async () => {
    await decline(repo({ requestAccess: jest.fn(async () => denied) }));

    await press('Continue without it');

    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(navigations()).toBe(1);
  });

  test('AC 11 Not now on Declined goes to /activity', async () => {
    const requestAccess = jest.fn(async () => denied);
    await decline(repo({ requestAccess }));
    expect(screen.getByRole('image', { name: 'Step 2 of 4' })).toBeOnTheScreen();

    await press('Not now');

    expect(router.dismissTo).toHaveBeenCalledWith('/activity');
    expect(requestAccess).toHaveBeenCalledTimes(1);
    expect(navigations()).toBe(1);
  });
});

describe('AC 10 iOS declined', () => {
  beforeEach(() => jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' }));

  test('AC 10 iOS', async () => {
    const openSettings = jest.fn((): Promise<void> => Promise.reject(new Error('MARKER')));
    await decline(repo({ requestAccess: jest.fn(async () => denied), openSettings }), 'Apple Health');

    for (const text of [
      "That's fine. Your scores still work.",
      "VOLO Scores come from your blood. Without Apple Health, you won't get a weekly plan or see how your activity lines up with your results.",
      "iPhone keeps your Health choices private, so Volo can't see what you allowed. Volo only asks once, so to allow access later go to Settings › Health › Data Access & Devices › Volo.",
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open Health Connect settings' })).toBeNull();
    expect(screen.queryByText(/If Android stops asking/)).toBeNull();

    await press('Open Settings');
    await act(async () => {});
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/MARKER/)).toBeNull();

    await press('Continue without it');
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  test('AC 10 second visit asks again', async () => {
    const requestAccess = jest.fn(async () => denied);
    const first = await decline(repo({ requestAccess }), 'Apple Health');
    await first.view.unmount();

    await decline(repo({ requestAccess }), 'Apple Health');

    expect(requestAccess).toHaveBeenCalledTimes(2);
  });
});

describe('AC 9 late answers', () => {
  test.each<[string, (answer: ReturnType<typeof deferred<HealthAccess>>) => void]>([
    ['granted', (answer) => answer.resolve(granted)],
    ['denied', (answer) => answer.resolve(denied)],
    ['a rejection', (answer) => answer.reject(new Error('MARKER'))],
  ])('late answer after Not now does nothing (%s)', async (_name, settle) => {
    const answer = deferred<HealthAccess>();
    await mount(<ConnectRoute />, repo({ requestAccess: () => answer.promise }));
    await press('Continue with Health Connect');
    await press('Continue to Health Connect');

    await press('Not now');
    await act(async () => settle(answer));

    expect(router.dismissTo).toHaveBeenCalledTimes(1);
    expect(router.dismissTo).toHaveBeenCalledWith('/activity');
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('NOT CONNECTED')).toBeNull();
  });

  test('a late retry answer after Not now does nothing', async () => {
    const requestAccess = jest.fn(async (): Promise<HealthAccess> => denied);
    await decline(repo({ requestAccess }));
    await press('Try again');
    const answer = deferred<HealthAccess>();
    requestAccess.mockImplementation(() => answer.promise);
    await press('Continue to Health Connect');

    await press('Not now');
    await act(async () => answer.resolve(granted));

    expect(navigations()).toBe(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('AC 9 granted after unmount never navigates', async () => {
    const answer = deferred<HealthAccess>();
    const { view } = await mount(<ConnectRoute />, repo({ requestAccess: () => answer.promise }));
    await press('Continue with Health Connect');
    await press('Continue to Health Connect');

    await view.unmount();
    await act(async () => answer.resolve(granted));

    expect(navigations()).toBe(0);
  });
});

describe('L3 returning to Declined', () => {
  const returning = (getAccess: HealthRepository['getAccess']) => repo({ requestAccess: jest.fn(async () => denied), getAccess });

  test('granted resets health and goes to importing once', async () => {
    const { reset } = await decline(returning(jest.fn(async () => granted)));
    reset.mockClear();

    await emit('active');
    await emit('active');

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(router.replace).toHaveBeenCalledWith('/importing');
    expect(navigations()).toBe(1);
  });

  test.each<[string, () => Promise<HealthAccess>]>([
    ['denied', async () => denied],
    ['a failed read', rejected],
    ['stopped by Disconnect', async () => ({ status: 'denied' as const, stopped: true as const })],
  ])('%s stays on Declined', async (_name, answer) => {
    const getAccess = jest.fn(answer);
    const { reset } = await decline(returning(getAccess));
    reset.mockClear();

    await emit('active');

    expect(getAccess).toHaveBeenCalledTimes(1);
    expect(screen.getByText('NOT CONNECTED')).toBeOnTheScreen();
    expect(screen.queryByText(/MARKER/)).toBeNull();
    expect(reset).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });

  test('background reads nothing', async () => {
    const getAccess = jest.fn(async () => granted);
    await decline(returning(getAccess));

    await emit('background');

    expect(getAccess).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });

  test.each<[string, number]>([
    ['Try again', 0],
    ['Continue without it', 1],
    ['Not now', 1],
  ])('an answer after %s never reaches importing', async (name, expected) => {
    const answer = deferred<HealthAccess>();
    const { reset } = await decline(returning(() => answer.promise));
    await emit('active');

    await press(name);
    reset.mockClear();
    await act(async () => answer.resolve(granted));

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(router.replace).not.toHaveBeenCalled();
    expect(navigations()).toBe(expected);
  });

  test('an answer after unmount never navigates', async () => {
    const answer = deferred<HealthAccess>();
    const { reset, view } = await decline(returning(() => answer.promise));
    await emit('active');

    await view.unmount();
    reset.mockClear();
    expect(appStateHandlers.size).toBe(0);
    await act(async () => answer.resolve(granted));

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(0);
  });

  test('iOS and the earlier steps do not listen', async () => {
    const getAccess = jest.fn(async () => granted);
    const { view } = await mount(<ConnectRoute />, returning(getAccess));
    await emit('active');
    await press('Continue with Health Connect');
    await emit('active');
    await view.unmount();

    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    await decline(returning(getAccess), 'Apple Health');
    await emit('active');

    expect(getAccess).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });
});

describe('AC 13 dev step param', () => {
  test('AC 13 ?step=declined opens Declined in dev', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ step: 'declined' });
    await mount(<ConnectRoute />);
    expect(screen.getByText('NOT CONNECTED')).toBeOnTheScreen();
    expect(button('Try again')).toBeOnTheScreen();
  });

  test('a release build ignores ?step=declined', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ step: 'declined' });
    const flag = globalThis as unknown as { __DEV__: boolean };
    const was = flag.__DEV__;
    flag.__DEV__ = false;
    try {
      await mount(<ConnectRoute />);
      expect(screen.queryByText('NOT CONNECTED')).toBeNull();
      expect(button('Continue with Health Connect')).toBeOnTheScreen();
    } finally {
      flag.__DEV__ = was;
    }
  });
});
