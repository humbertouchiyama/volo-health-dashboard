import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { AppState, Platform, Text, type AppStateStatus } from 'react-native';

import { memoryConnectionStore } from '@/shared/health/connection-store';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthSourceError, type HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import type { HealthAccess } from '@/shared/health/types';

import { BlockedView, HealthGate, sourceName, syncAge } from '../blocked-view';
import { HEALTH_ACCESS_KEY } from '../use-health-access';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/'),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const MARKET = 'market://details?id=com.google.android.apps.healthdata';
const WEB = 'https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata';
const FAILED = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const CONTENT = 'ACTIVITY CONTENT';

const clients: QueryClient[] = [];
const appStateHandlers = new Set<(state: AppStateStatus) => void>();
const openURL = jest.mocked(Linking.openURL);

beforeEach(() => {
  jest.clearAllMocks();
  openURL.mockReset();
  openURL.mockResolvedValue(true);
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

// Overrides sit on a real FakeSource, so new interface members never break the stub.
const repo = (over: Partial<HealthRepository>) => Object.assign(new FakeSource(), over);
const access = (value: HealthAccess, over: Partial<HealthRepository> = {}) =>
  repo({ getAccess: jest.fn(async () => value), getLastDataDate: () => null, ...over });

async function gate(repository: HealthRepository, os: 'android' | 'ios' = 'android') {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const view = await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>
        <HealthGate os={os}>
          <Text>{CONTENT}</Text>
        </HealthGate>
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  return { client, view };
}

const emit = (state: AppStateStatus) => act(async () => appStateHandlers.forEach((handler) => handler(state)));
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const buttons = () => screen.queryAllByRole('button').map((button) => button.props.accessibilityLabel);

const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};

test('sourceName follows the platform', () => {
  expect(sourceName('android')).toBe('Health Connect');
  expect(sourceName('ios')).toBe('Apple Health');
});

describe('AC 10 the gate', () => {
  test('checking draws an empty themed view', async () => {
    await gate(repo({ getAccess: () => new Promise(() => {}) }));

    expect(screen.getByTestId('health-checking')).toBeOnTheScreen();
    expect(screen.queryByText(CONTENT)).toBeNull();
    expect(screen.queryByText('Activity')).toBeNull();
  });

  test('granted draws the children', async () => {
    await gate(new FakeSource());

    expect(await screen.findByText(CONTENT)).toBeOnTheScreen();
    expect(screen.queryByText('WHAT STILL WORKS')).toBeNull();
  });

  test('denied on Android', async () => {
    await gate(access({ status: 'denied' }, { getLastDataDate: () => '2026-11-26' }));

    expect(await screen.findByRole('header', { name: 'Activity' })).toBeOnTheScreen();
    expectTexts(
      'HEALTH CONNECT · ACCESS OFF',
      "Volo can't read your activity",
      'Volo has no access in Health Connect. Allow it to see your activity.',
      'WHAT STILL WORKS',
      'VOLO Scores, VOLO Age and lab results',
      'Weekly plan paused · last data NOV 26',
    );
    expect(buttons()).toEqual(['Open Health Connect', 'Why Volo asks for this']);
    // 'denied' also follows a first refusal, when nothing was ever on.
    expect(screen.queryByText(/turned off/)).toBeNull();
    expect(screen.queryByText(CONTENT)).toBeNull();
  });

  test.each(['notInstalled', 'updateRequired'] as const)('%s draws the install view', async (status) => {
    await gate(access({ status }));

    expect(await screen.findByText('Health Connect needs installing')).toBeOnTheScreen();
    expectTexts(
      'HEALTH CONNECT · NOT INSTALLED',
      'On Android 13 and earlier, Health Connect is a separate app from Google Play. It is where Volo reads steps, workouts and sleep from your other apps.',
      'WHAT STILL WORKS',
      'VOLO Scores, VOLO Age and lab results',
      'Weekly plan paused · last data NONE',
    );
    expect(buttons()).toEqual(['Get it on Google Play', 'Log workouts by hand instead']);
  });

  test('denied on iOS never says access was turned off', async () => {
    await gate(access({ status: 'denied' }), 'ios');

    expect(await screen.findByText('APPLE HEALTH · NOT CONNECTED')).toBeOnTheScreen();
    expectTexts(
      "Volo can't read your activity",
      "Volo doesn't have access to Apple Health yet. Connect it and your activity shows up here.",
      'WHAT STILL WORKS',
      'Weekly plan paused',
    );
    expect(buttons()).toEqual(['Connect Apple Health', 'Why Volo asks for this']);
    expect(screen.queryByText(/turned off/)).toBeNull();
  });

  test('unsupported has no button', async () => {
    await gate(access({ status: 'unsupported' }), 'ios');

    expect(await screen.findByText('APPLE HEALTH · NOT AVAILABLE')).toBeOnTheScreen();
    expectTexts("Apple Health isn't available", 'This device does not support Apple Health.', 'Weekly plan paused');
    expect(buttons()).toEqual([]);
  });
});

describe('AC 15 last data', () => {
  test.each([
    ['denied', '2026-11-26', 'Weekly plan paused · last data NOV 26'],
    ['denied', null, 'Weekly plan paused'],
    ['notInstalled', '2026-11-26', 'Weekly plan paused · last data NOV 26'],
    ['notInstalled', null, 'Weekly plan paused · last data NONE'],
    ['unsupported', null, 'Weekly plan paused'],
  ] as const)('%s with %s', async (kind, lastData, line) => {
    await render(<BlockedView kind={kind} os="android" lastData={lastData} />);

    expect(screen.getByText(line)).toBeOnTheScreen();
  });

  test('the fake source gives the design date', async () => {
    await gate(new FakeSource({ scenario: 'permissionDenied' }));

    expect(await screen.findByText('Weekly plan paused · last data NOV 26')).toBeOnTheScreen();
  });
});

describe('AC 11 actions', () => {
  test('Android denied opens the settings once', async () => {
    const openSettings = jest.fn(async () => {});
    await gate(access({ status: 'denied' }, { openSettings }));
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');

    await press('Open Health Connect');

    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  test('iOS denied pushes /connect and never opens settings', async () => {
    const openSettings = jest.fn(async () => {});
    await gate(access({ status: 'denied' }, { openSettings }), 'ios');
    await screen.findByText('APPLE HEALTH · NOT CONNECTED');

    await press('Connect Apple Health');

    expect(router.push).toHaveBeenCalledWith('/connect');
    expect(openSettings).not.toHaveBeenCalled();
  });

  test('f1 u2 no open-settings button when the repository has none', async () => {
    const without = access({ status: 'denied' }, { openSettings: undefined as unknown as HealthRepository['openSettings'] });
    await gate(without);
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');

    expect(buttons()).toEqual(['Why Volo asks for this']);
  });

  test('f1 u2 a rejected open resets the health queries and shows why, with Try again', async () => {
    const getAccess = jest.fn(async (): Promise<HealthAccess> => ({ status: 'denied' }));
    const openSettings = jest.fn(() => Promise.reject(new HealthSourceError('updateRequired')));
    const { client } = await gate(access({ status: 'denied' }, { getAccess, openSettings }));
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');
    const reset = jest.spyOn(client, 'resetQueries');

    await press('Open Health Connect');

    expect(await screen.findByText('Install or update Health Connect from the Play Store, then try again.')).toBeOnTheScreen();
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    await waitFor(() => expect(getAccess).toHaveBeenCalledTimes(2));

    getAccess.mockResolvedValue({ status: 'updateRequired' });
    await press('Try again');

    expect(await screen.findByText('Health Connect needs installing')).toBeOnTheScreen();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  test('f1 u2 AC 16 any other open failure shows our own copy, never native text', async () => {
    const openSettings = jest.fn(() => Promise.reject(new Error('MARKER')));
    await gate(access({ status: 'denied' }, { openSettings }));
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');

    await press('Open Health Connect');

    expect(await screen.findByText("Couldn't open Health Connect. Try again.")).toBeOnTheScreen();
    expect(screen.queryByText(/MARKER/)).toBeNull();
  });

  test('f1 u2 a stub that returns nothing is accepted', async () => {
    const openSettings = jest.fn() as unknown as HealthRepository['openSettings'];
    await gate(access({ status: 'denied' }, { openSettings }));
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');

    await press('Open Health Connect');

    expect(screen.queryByText('Try again')).toBeNull();
  });

  test.each([
    ['the market link', [], [[MARKET]]],
    ['the web link when market rejects', [MARKET], [[MARKET], [WEB]]],
    ['nothing more when both reject', [MARKET, WEB], [[MARKET], [WEB]]],
  ])('not installed opens %s', async (_name, rejected, calls) => {
    openURL.mockImplementation(async (url) => {
      if ((rejected as string[]).includes(url)) throw new Error('MARKER');
      return true;
    });
    await gate(access({ status: 'notInstalled' }));
    await screen.findByText('Health Connect needs installing');

    await press('Get it on Google Play');

    await waitFor(() => expect(openURL.mock.calls).toEqual(calls));
    expect(screen.getByText('Health Connect needs installing')).toBeOnTheScreen();
    expect(screen.queryByText(/MARKER/)).toBeNull();
  });

  test.each([
    ['denied', 'Why Volo asks for this'],
    ['notInstalled', 'Log workouts by hand instead'],
  ] as const)('the %s secondary button does nothing', async (status, name) => {
    const openSettings = jest.fn(async () => {});
    await gate(access({ status }, { openSettings }));
    await screen.findByText('WHAT STILL WORKS');

    await press(name);

    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(openSettings).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();
  });
});

describe('AC 10 AC 16 a failed access check', () => {
  test('shows our copy without the native text, and Try again reads again', async () => {
    const getAccess = jest.fn((): Promise<HealthAccess> => Promise.reject(new Error('MARKER')));
    await gate(repo({ getAccess }));

    expect(await screen.findByText(FAILED)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Activity' })).toBeOnTheScreen();
    expect(screen.queryByText(/MARKER/)).toBeNull();
    expect(screen.queryByText(CONTENT)).toBeNull();
    expect(getAccess).toHaveBeenCalledTimes(1);

    getAccess.mockResolvedValue({ status: 'granted', types: ['steps'], pastData: 'offered' });
    await press('Try again');

    expect(await screen.findByText(CONTENT)).toBeOnTheScreen();
  });

  test('a failed re-read keeps a granted screen', async () => {
    const getAccess = jest.fn(async (): Promise<HealthAccess> => ({ status: 'granted', types: ['steps'], pastData: 'offered' }));
    const { client } = await gate(repo({ getAccess }));
    await screen.findByText(CONTENT);

    getAccess.mockRejectedValue(new Error('MARKER'));
    await emit('active');
    await waitFor(() => expect(client.getQueryState(HEALTH_ACCESS_KEY)?.status).toBe('error'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20))); // let the observer's batched notify render

    expect(getAccess).toHaveBeenCalledTimes(2);
    expect(screen.getByText(CONTENT)).toBeOnTheScreen();
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

describe('AC 12 returning to the app', () => {
  test('re-reads access when active again and shows the children', async () => {
    const getAccess = jest.fn(async (): Promise<HealthAccess> => ({ status: 'denied' }));
    await gate(access({ status: 'denied' }, { getAccess }));
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');

    getAccess.mockResolvedValue({ status: 'granted', types: ['steps'], pastData: 'offered' });
    await emit('background');
    expect(getAccess).toHaveBeenCalledTimes(1);
    await emit('active');

    expect(await screen.findByText(CONTENT)).toBeOnTheScreen();
    expect(getAccess).toHaveBeenCalledTimes(2);
  });

  test('clears a settings failure', async () => {
    const openSettings = jest.fn(() => Promise.reject(new HealthSourceError('notInstalled')));
    await gate(access({ status: 'denied' }, { openSettings }));
    await screen.findByText('HEALTH CONNECT · ACCESS OFF');
    await press('Open Health Connect');
    await screen.findByText('Try again');

    await emit('active');

    expect(await screen.findByText('HEALTH CONNECT · ACCESS OFF')).toBeOnTheScreen();
    expect(screen.queryByText('Try again')).toBeNull();
  });

  test('stops listening on unmount', async () => {
    const { view } = await gate(new FakeSource());
    await screen.findByText(CONTENT);
    expect(appStateHandlers.size).toBe(1);

    await view.unmount();

    expect(appStateHandlers.size).toBe(0);
  });
});

describe('u11 AC 16 disconnected in Volo', () => {
  const stopped = () => new FakeSource({ store: memoryConnectionStore({ stopped: true }) });
  const links = () => screen.queryAllByRole('link').map((link) => link.props.accessibilityLabel);

  test('Android: the source line opens Manage and Reconnect opens Connect', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await gate(stopped(), 'android');

    expect(await screen.findByText('HEALTH CONNECT · DISCONNECTED ›')).toBeOnTheScreen();
    expectTexts("Volo can't read your activity", 'WHAT STILL WORKS');
    expect(links()).toEqual(['HEALTH CONNECT · DISCONNECTED ›']);
    expect(buttons()).toEqual(['Reconnect Health Connect', 'Why Volo asks for this']);

    await fireEvent.press(screen.getByRole('link', { name: 'HEALTH CONNECT · DISCONNECTED ›' }));
    await press('Reconnect Health Connect');

    expect(jest.mocked(router.push).mock.calls).toEqual([['/manage'], ['/connect']]);
  });

  test('iOS: the source line opens Manage and the primary stays Connect Apple Health', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await gate(stopped(), 'ios');

    expect(await screen.findByText('APPLE HEALTH · DISCONNECTED ›')).toBeOnTheScreen();
    expect(buttons()).toEqual(['Connect Apple Health', 'Why Volo asks for this']);

    await fireEvent.press(screen.getByRole('link', { name: 'APPLE HEALTH · DISCONNECTED ›' }));
    await press('Connect Apple Health');

    expect(jest.mocked(router.push).mock.calls).toEqual([['/manage'], ['/connect']]);
  });

  test('a forced iOS gate on Android carries the platform to Manage', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await gate(stopped(), 'ios');

    await fireEvent.press(await screen.findByRole('link', { name: 'APPLE HEALTH · DISCONNECTED ›' }));

    expect(jest.mocked(router.push).mock.calls).toEqual([[{ pathname: '/manage', params: { platform: 'ios' } }]]);
  });

  test('a plain denied view has no link and keeps Open Health Connect', async () => {
    await gate(access({ status: 'denied' }), 'android');

    expect(await screen.findByText('HEALTH CONNECT · ACCESS OFF')).toBeOnTheScreen();
    expect(links()).toEqual([]);
    expect(buttons()).toEqual(['Open Health Connect', 'Why Volo asks for this']);
  });
});

test('u11 syncAge counts minutes, then hours', () => {
  expect(syncAge(1_000, 1_000 + 30_000)).toBe('JUST NOW');
  expect(syncAge(1_000, 1_000 + 8 * 60_000)).toBe('8 MIN AGO');
  expect(syncAge(1_000, 1_000 + 2 * 60 * 60_000)).toBe('2 H AGO');
});
