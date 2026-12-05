import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import ManageRoute from '@/app/manage';
import { DisconnectSheet } from '@/features/connect/components/manage-screen';
import { MANAGE_KEY } from '@/features/connect/hooks/use-manage';
import { memoryConnectionStore } from '@/shared/health/connection-store';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthSourceError, type HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { DISCONNECT_FAILED, HEALTH_DATA_TYPES, type HealthAccess, type HealthDataType, type PastData } from '@/shared/health/types';
import { HEALTH_WEEK_KEY } from '@/shared/health/use-health-week';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const FAILED = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const LABELS = ['Steps', 'Workouts', 'Heart rate', 'Resting heart rate', 'Sleep', 'VO₂ max'];
const USES = ['ACTIVITY · DAILY GOAL', 'WEEKLY PLAN · LIVER · METABOLIC', 'HEART · LUNG TRENDS', 'HEART TREND', 'BRAIN · RECOVERY', 'HEART · LONGEVITY'];
const STOPPED_TITLE = 'Volo no longer reads your activity';
const ANDROID_OFF = 'Volo gave up its access in Health Connect. Nothing new is read until you reconnect and allow it again.';
const IOS_OFF = 'Nothing new is read until you turn it back on. Your iPhone permissions stay as they are, so turning it back on needs no setup.';
const IOS_PATH = "To remove Volo's access completely, go to Settings › Health › Data Access & Devices › Volo.";

const clients: QueryClient[] = [];
const appStateHandlers = new Set<(state: AppStateStatus) => void>();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(router.canGoBack).mockReturnValue(true);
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

// Overrides sit on a real FakeSource, so new interface members never break the stub.
const repo = (over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource(), over);
const stoppedRepo = (over: Partial<HealthRepository> = {}) =>
  Object.assign(new FakeSource({ store: memoryConnectionStore({ stopped: true }) }), over);
const granted = (types: HealthDataType[] = [...HEALTH_DATA_TYPES], pastData: PastData = 'offered'): HealthAccess => ({
  status: 'granted',
  types,
  pastData,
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

async function mount(repository: HealthRepository = repo(), seed?: (client: QueryClient) => Promise<void>) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await seed?.(client);
  const reset = jest.spyOn(client, 'resetQueries');
  const refetch = jest.spyOn(client, 'refetchQueries');
  const view = await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={repository}>
        <ManageRoute />
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
  await flush();
  return { client, reset, refetch, view };
}

const flush = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 10)));
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const sheet = () => within(screen.getByTestId('disconnect-sheet'));
const pressInSheet = (name: string) => fireEvent.press(sheet().getByRole('button', { name }));
const closeByBack = () => fireEvent(screen.getByTestId('disconnect-modal'), 'requestClose');
const statuses = () => screen.queryAllByText(/^(ALLOWED|OFF|DATA SEEN|NO DATA YET)$/).map((node) => node.props.children);
const navigations = () =>
  [router.push, router.replace, router.dismissTo, router.back].reduce((sum, fn) => sum + jest.mocked(fn).mock.calls.length, 0);
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const emit = (state: AppStateStatus) => act(async () => appStateHandlers.forEach((handler) => handler(state)));

describe('connected, Android', () => {
  test('AC 2 all granted: six rows in order with use lines, all ALLOWED, 6 OF 6', async () => {
    await mount();

    expectTexts('CONNECTED DATA', 'Health Connect', 'CONNECTED', 'VOLO READS · 6 OF 6 TYPES · READ ONLY', ...LABELS, ...USES);
    const labels = screen.queryAllByText(new RegExp(`^(${LABELS.join('|')})$`)).map((node) => node.props.children);
    expect(labels).toEqual(LABELS);
    expect(statuses()).toEqual(Array(6).fill('ALLOWED'));
    expectTexts(
      'Turning single types on or off happens in Health Connect. Anything you turn off only hides the parts of Volo that use it.',
      'Disconnect Health Connect',
      'Volo stops reading new activity. Your VOLO Scores, VOLO Age and lab results are not affected.',
    );
    expect(button('Change data types in Health Connect')).toBeOnTheScreen();
  });

  test('AC 3 Workouts without workouts in types is OFF and the head counts 5', async () => {
    await mount(repo({ getAccess: async () => granted(HEALTH_DATA_TYPES.filter((type) => type !== 'workouts')) }));

    expectTexts('VOLO READS · 5 OF 6 TYPES · READ ONLY');
    expect(statuses()).toEqual(['ALLOWED', 'OFF', 'ALLOWED', 'ALLOWED', 'ALLOWED', 'ALLOWED']);
  });

  test('a reset keeps the connected view while it reads again', async () => {
    const getAccess = jest.fn(async () => granted());
    const { client } = await mount(repo({ getAccess }));
    getAccess.mockImplementation(() => new Promise(() => {}));

    await act(async () => void client.resetQueries({ queryKey: ['health'] }));
    await flush();

    expectTexts('VOLO READS · 6 OF 6 TYPES · READ ONLY');
  });
});

describe('connected, iOS', () => {
  test.each([
    ['an iPhone', 'ios', {}],
    ['the dev override on Android', 'android', { platform: 'ios' }],
  ] as const)('AC 4 on %s rows follow seen data, with the iOS note and no HISTORY', async (_name, os, params) => {
    jest.replaceProperty(Platform, 'OS', os);
    jest.mocked(useLocalSearchParams).mockReturnValue(params);
    const getHistoryCount = jest.fn(FakeSource.prototype.getHistoryCount);
    await mount(repo({ getHistoryCount, getAccess: async () => granted(['steps'], 'offered') }));

    expectTexts('Apple Health', 'VOLO ASKS FOR · 6 TYPES · READ ONLY');
    expect(statuses()).toEqual(['DATA SEEN', 'DATA SEEN', 'DATA SEEN', 'DATA SEEN', 'DATA SEEN', 'NO DATA YET']);
    expect(getHistoryCount.mock.calls.map(([type, options]) => [type, options])).toEqual(
      ['steps', 'workouts', 'heartRate', 'restingHeartRate', 'sleep', 'vo2Max'].map((type) => [type, undefined]),
    );
    expectTexts("iPhone doesn't tell apps which types you allowed, so Volo shows what data has arrived. Change access in the Settings app.");
    expect(button('Open Health settings')).toBeOnTheScreen();
    expect(screen.queryByText('HISTORY')).toBeNull();
  });

  test('AC 4 one rejected count shows NO DATA YET for that row only', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const source = new FakeSource();
    await mount(
      repo({
        getHistoryCount: (type) => (type === 'sleep' ? Promise.reject(new Error('MARKER')) : source.getHistoryCount(type)),
      }),
    );

    expect(statuses()).toEqual(['DATA SEEN', 'DATA SEEN', 'DATA SEEN', 'DATA SEEN', 'NO DATA YET', 'NO DATA YET']);
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

describe('AC 5 the status line', () => {
  test('a week read 8 minutes ago says SYNCED 8 MIN AGO', async () => {
    const now = new Date().getTime();
    await mount(repo(), async (client) => {
      client.setQueryData([...HEALTH_WEEK_KEY, 37], { status: 'empty' }, { updatedAt: now - 10 * 60_000 });
      client.setQueryData([...HEALTH_WEEK_KEY, null], { status: 'empty' }, { updatedAt: now - 8 * 60_000 - 30_000 });
    });

    expectTexts('CONNECTED · SYNCED 8 MIN AGO');
  });

  test('a week read that finishes while Manage is open updates the line', async () => {
    const { client } = await mount();
    expectTexts('CONNECTED');

    await act(async () => void client.setQueryData([...HEALTH_WEEK_KEY, 37], { status: 'empty' }));
    await flush();

    expectTexts('CONNECTED · SYNCED JUST NOW');
  });

  test('a pending or errored week read, or none, says CONNECTED', async () => {
    await mount(repo(), async (client) => {
      void client.prefetchQuery({ queryKey: [...HEALTH_WEEK_KEY, 1], queryFn: () => new Promise(() => {}) });
      await client.prefetchQuery({ queryKey: [...HEALTH_WEEK_KEY, 2], queryFn: () => Promise.reject(new Error('MARKER')), retry: false });
    });

    expectTexts('CONNECTED');
    expect(screen.queryByText(/SYNCED/)).toBeNull();
  });
});

describe('AC 6 past data', () => {
  test('offered shows HISTORY; Allow asks once while pending, then the row follows the answer', async () => {
    const ask = deferred<HealthAccess>();
    const requestPastData = jest.fn(() => ask.promise);
    await mount(repo({ requestPastData }));
    expectTexts('HISTORY', 'Past data', 'Only the last 30 days are shared', 'Allow');

    await press('Allow past data');
    expect(button('Allow past data')).toBeDisabled();
    await press('Allow past data');
    expect(requestPastData).toHaveBeenCalledTimes(1);

    await act(async () => ask.resolve(granted(undefined, 'requested')));
    await flush();
    expect(screen.queryByText('HISTORY')).toBeNull();
  });

  test.each([
    ['a plain error', new Error('MARKER'), "Couldn't ask for past data. Try again."],
    ['a source error', new HealthSourceError('updateRequired'), 'Install or update Health Connect from the Play Store, then try again.'],
  ])('a rejection with %s keeps the row with its line, and the next press retries', async (_name, error, line) => {
    const requestPastData = jest.fn(() => Promise.reject(error));
    await mount(repo({ requestPastData }));

    await press('Allow past data');
    await flush();
    expectTexts('HISTORY', line);
    expect(button('Allow past data')).toBeEnabled();

    await press('Allow past data');
    await flush();
    expect(requestPastData).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('MARKER')).toBeNull();
  });

  test.each(['notOffered', 'requested'] as const)('%s shows no HISTORY', async (pastData) => {
    await mount(repo({ getAccess: async () => granted(undefined, pastData) }));

    expect(screen.queryByText('HISTORY')).toBeNull();
    expect(screen.queryByText('Past data')).toBeNull();
  });
});

describe('AC 7 settings', () => {
  test('the button opens settings', async () => {
    const openSettings = jest.fn(async () => {});
    await mount(repo({ openSettings }));

    await press('Change data types in Health Connect');
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['a plain error', new Error('MARKER'), "Couldn't open Health Connect. Try again."],
    ['a source error', new HealthSourceError('notInstalled'), new HealthSourceError('notInstalled').message],
  ])('a rejection with %s shows its line and the screen stays', async (_name, error, line) => {
    await mount(repo({ openSettings: () => Promise.reject(error) }));

    await press('Change data types in Health Connect');
    await flush();

    expectTexts(line, 'VOLO READS · 6 OF 6 TYPES · READ ONLY');
    expect(navigations()).toBe(0);
  });

  test('a new settings press drops the last error', async () => {
    const openSettings = jest.fn(async () => {});
    openSettings.mockImplementationOnce(() => Promise.reject(new Error('MARKER')));
    await mount(repo({ openSettings }));
    await press('Change data types in Health Connect');
    await flush();
    expectTexts("Couldn't open Health Connect. Try again.");

    await press('Change data types in Health Connect');
    await flush();

    expect(screen.queryByText("Couldn't open Health Connect. Try again.")).toBeNull();
  });

  test('returning to the app forgets a failed open', async () => {
    await mount(repo({ openSettings: () => Promise.reject(new Error('MARKER')) }));

    await press('Change data types in Health Connect');
    await flush();
    await emit('active');
    await flush();

    expect(screen.queryByText("Couldn't open Health Connect. Try again.")).toBeNull();
  });

  test('on iOS the line names Apple Health', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await mount(repo({ openSettings: () => Promise.reject(new Error('MARKER')) }));

    await press('Open Health settings');
    await flush();
    expectTexts("Couldn't open Apple Health. Try again.");
  });
});

describe('AC 8 AC 9 the disconnect sheet', () => {
  test.each([
    ['android', 'Disconnect', 'Disconnect Health Connect?', 'Data in Health Connect stays on your phone.'],
    ['ios', 'Stop reading', 'Stop reading Apple Health?', 'Data in Apple Health stays on your iPhone.'],
  ] as const)('AC 8 %s: the artboard lines, no delete switch; Cancel and back close it and call nothing', async (os, action, title, stays) => {
    jest.replaceProperty(Platform, 'OS', os);
    const disconnect = jest.fn(async () => {});
    await mount(repo({ disconnect }));

    await press(action);
    expect(sheet().getByText(title)).toBeOnTheScreen();
    for (const text of ['01', '02', '03', 'Your weekly plan and activity charts pause.', 'Scores, VOLO Age and lab results stay as they are.', stays]) {
      expect(sheet().getByText(text)).toBeOnTheScreen();
    }
    expect(screen.queryByText('Also delete activity Volo imported')).toBeNull();

    await pressInSheet('Cancel');
    expect(screen.queryByText(title)).toBeNull();

    await press(action);
    await closeByBack();
    expect(screen.queryByText(title)).toBeNull();
    expect(disconnect).not.toHaveBeenCalled();
    expect(navigations()).toBe(0);
  });

  test('AC 9 confirm disconnects once; Cancel and back wait; success shows the stopped view', async () => {
    const answer = deferred<void>();
    const source = new FakeSource();
    const disconnect = jest.fn(() => answer.promise.then(() => FakeSource.prototype.disconnect.call(source)));
    const { reset } = await mount(Object.assign(source, { disconnect }));

    await press('Disconnect');
    await pressInSheet('Disconnect');
    await pressInSheet('Disconnect');
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(sheet().getByRole('button', { name: 'Disconnect' })).toBeDisabled();

    await pressInSheet('Cancel');
    await closeByBack();
    expect(sheet().getByText('Disconnect Health Connect?')).toBeOnTheScreen();

    await act(async () => answer.resolve());
    await flush();
    expect(screen.getByText(STOPPED_TITLE)).toBeOnTheScreen();
    expect(screen.queryByTestId('disconnect-sheet')).toBeNull();
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(0);
  });

  test('AC 9 a rejection keeps the sheet with the error and confirm retries', async () => {
    const disconnect = jest.fn(() => Promise.reject(new Error(DISCONNECT_FAILED)));
    const { reset } = await mount(repo({ disconnect }));

    await press('Disconnect');
    await pressInSheet('Disconnect');
    await flush();

    expect(sheet().getByText(DISCONNECT_FAILED)).toBeOnTheScreen();
    expect(sheet().getByText('Disconnect Health Connect?')).toBeOnTheScreen();
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });

    await pressInSheet('Disconnect');
    await flush();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  test('AC 9 a rejection after the flag was saved resets, the view follows, and the sheet stays to retry', async () => {
    const source = new FakeSource();
    const disconnect = jest.fn(async () => {
      await FakeSource.prototype.disconnect.call(source);
      throw new Error(DISCONNECT_FAILED);
    });
    const { reset } = await mount(Object.assign(source, { disconnect }));

    await press('Disconnect');
    await pressInSheet('Disconnect');
    await flush();

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(screen.getByText(STOPPED_TITLE)).toBeOnTheScreen();
    expect(sheet().getByText(DISCONNECT_FAILED)).toBeOnTheScreen();

    await pressInSheet('Disconnect');
    await flush();
    expect(disconnect).toHaveBeenCalledTimes(2);

    await pressInSheet('Cancel');
    expect(screen.queryByTestId('disconnect-sheet')).toBeNull();
    expect(screen.getByText(STOPPED_TITLE)).toBeOnTheScreen();
  });

  test('Cancel drops the disconnect error', async () => {
    await mount(repo({ disconnect: () => Promise.reject(new Error(DISCONNECT_FAILED)) }));
    await press('Disconnect');
    await pressInSheet('Disconnect');
    await flush();
    expect(sheet().getByText(DISCONNECT_FAILED)).toBeOnTheScreen();

    await pressInSheet('Cancel');
    await press('Disconnect');

    expect(screen.queryByText(DISCONNECT_FAILED)).toBeNull();
  });

  test('an answer after the sheet unmounted never calls onClose', async () => {
    const answer = deferred<void>();
    const onClose = jest.fn();
    const view = await render(<DisconnectSheet os="android" visible onConfirm={() => answer.promise} onClose={onClose} />);
    await pressInSheet('Disconnect');

    await view.unmount();
    await act(async () => answer.resolve());

    expect(onClose).not.toHaveBeenCalled();
  });

  test.each(['resolve', 'reject'] as const)('AC 9 Manage unmounted before the answer (%s): reset still runs, nothing else', async (outcome) => {
    const answer = deferred<void>();
    const errors = jest.spyOn(console, 'error');
    const { reset, view } = await mount(repo({ disconnect: () => answer.promise }));

    await press('Disconnect');
    await pressInSheet('Disconnect');
    await view.unmount();
    await act(async () => (outcome === 'resolve' ? answer.resolve() : answer.reject(new Error(DISCONNECT_FAILED))));
    await flush();

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(navigations()).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('the stopped view', () => {
  test.each([
    ['2026-11-26', 'DISCONNECTED · LAST DATA NOV 26'],
    [null, 'DISCONNECTED'],
  ])('AC 10 last data %s reads %s', async (last, line) => {
    await mount(stoppedRepo({ getLastDataDate: () => last }));

    expectTexts(line);
  });

  test('AC 10 AC 11 Android body, what still works, and Reconnect opens Connect', async () => {
    await mount(stoppedRepo());

    expectTexts(
      'Health Connect',
      STOPPED_TITLE,
      ANDROID_OFF,
      'WHAT STILL WORKS',
      'VOLO Scores, VOLO Age and lab results',
      'Weekly plan paused · you can log sessions by hand',
    );
    expect(screen.queryByText(IOS_PATH)).toBeNull();
    expect(screen.queryByText(/already imported/)).toBeNull();
    await fireEvent.press(screen.getByText('Weekly plan paused · you can log sessions by hand'));
    expect(navigations()).toBe(0);
    for (const role of ['button', 'link'] as const) expect(screen.queryByRole(role, { name: /Weekly plan paused/ })).toBeNull();

    await press('Reconnect Health Connect');
    expect(jest.mocked(router.push).mock.calls).toEqual([['/connect']]);
  });

  test('AC 10 iOS body with the Settings path line', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await mount(stoppedRepo());

    expectTexts('Apple Health', STOPPED_TITLE, IOS_OFF, IOS_PATH, 'WHAT STILL WORKS');
    expect(button('Start reading again')).toBeOnTheScreen();
  });

  test('AC 11 iOS Start reading again asks once while pending; granted resets and shows the connected view', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const source = stoppedRepo();
    const answer = deferred<void>();
    const requestAccess = jest.fn((types?: readonly HealthDataType[]) => answer.promise.then(() => FakeSource.prototype.requestAccess.call(source, types)));
    const { reset } = await mount(Object.assign(source, { requestAccess }));

    await press('Start reading again');
    expect(button('Start reading again')).toBeDisabled();
    await press('Start reading again');
    expect(requestAccess).toHaveBeenCalledTimes(1);

    await act(async () => answer.resolve());
    await flush();
    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expect(button('Open Health settings')).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't start reading. Try again.")).toBeNull();
  });

  test.each([
    ['denied', async () => ({ status: 'denied' as const, stopped: true as const })],
    ['a rejection', () => Promise.reject(new Error('MARKER'))],
  ])('AC 11 iOS %s keeps the stopped view with its line', async (_name, requestAccess) => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { reset } = await mount(stoppedRepo({ requestAccess }));

    await press('Start reading again');
    await flush();

    expect(reset).toHaveBeenCalledWith({ queryKey: ['health'] });
    expectTexts(STOPPED_TITLE, "Couldn't start reading. Try again.");
    expect(button('Start reading again')).toBeEnabled();
  });
});

describe('entry and errors', () => {
  test.each([
    ['denied', { status: 'denied' }],
    ['notInstalled', { status: 'notInstalled' }],
    ['updateRequired', { status: 'updateRequired' }],
    ['unsupported', { status: 'unsupported' }],
  ] as const)('AC 12 %s returns to Activity', async (_name, access) => {
    await mount(repo({ getAccess: async () => access }));

    expect(jest.mocked(router.dismissTo).mock.calls).toEqual([['/activity']]);
    expect(screen.queryByText('Disconnect')).toBeNull();
  });

  test('AC 1 a cached denied read from before a regrant does not leave', async () => {
    await mount(repo(), async (client) => {
      client.setQueryData([...MANAGE_KEY, 'android'], { access: { status: 'denied' }, seen: null });
    });

    expectTexts('VOLO READS · 6 OF 6 TYPES · READ ONLY');
    expect(navigations()).toBe(0);
  });

  test('AC 13 a failed re-read of a cached denied read shows the block and does not leave', async () => {
    await mount(repo({ getAccess: () => Promise.reject(new Error('MARKER')) }), async (client) => {
      client.setQueryData([...MANAGE_KEY, 'android'], { access: { status: 'denied' }, seen: null });
    });

    expectTexts(FAILED);
    expect(navigations()).toBe(0);
  });

  test('AC 12 stopped shows the stopped view and stays', async () => {
    await mount(stoppedRepo());

    expectTexts(STOPPED_TITLE);
    expect(navigations()).toBe(0);
  });

  test('AC 13 a failed read shows the shared block and Try again reads again', async () => {
    const getAccess = jest.fn<Promise<HealthAccess>, []>(() => Promise.reject(new Error('MARKER')));
    await mount(repo({ getAccess }));

    expectTexts(FAILED);
    expect(screen.queryByText('MARKER')).toBeNull();

    getAccess.mockResolvedValueOnce(granted());
    await press('Try again');
    await flush();

    expect(getAccess).toHaveBeenCalledTimes(2);
    expectTexts('VOLO READS · 6 OF 6 TYPES · READ ONLY');
    expect(navigations()).toBe(0);
  });

  test('unmounting Manage removes its AppState listener', async () => {
    const { view } = await mount();
    expect(appStateHandlers.size).toBeGreaterThan(0);

    await view.unmount();

    expect(appStateHandlers.size).toBe(0);
  });

  test('AC 14 returning to active refetches health queries', async () => {
    const { refetch } = await mount();

    await emit('background');
    expect(refetch).not.toHaveBeenCalled();
    await emit('active');

    expect(refetch).toHaveBeenCalledWith({ queryKey: ['health'] });
  });
});

describe('AC 15 back', () => {
  test.each([
    [true, 'back'],
    [false, 'dismissTo'],
  ] as const)('the chevron with canGoBack %s uses %s', async (can, method) => {
    jest.mocked(router.canGoBack).mockReturnValue(can);
    await mount();

    await press('Back to Activity');

    if (method === 'back') expect(router.back).toHaveBeenCalledTimes(1);
    else expect(jest.mocked(router.dismissTo).mock.calls).toEqual([['/activity']]);
    expect(navigations()).toBe(1);
  });

  test.each([true, false])('the stopped Back to Activity link with canGoBack %s', async (can) => {
    jest.mocked(router.canGoBack).mockReturnValue(can);
    await mount(stoppedRepo());

    await fireEvent.press(screen.getByRole('link', { name: 'Back to Activity' }));

    if (can) expect(router.back).toHaveBeenCalledTimes(1);
    else expect(jest.mocked(router.dismissTo).mock.calls).toEqual([['/activity']]);
  });
});

test('AC 18 no ™ in the connected, sheet or stopped views', async () => {
  const tree = () => JSON.stringify(screen.toJSON());
  for (const os of ['android', 'ios'] as const) {
    jest.replaceProperty(Platform, 'OS', os);
    const connected = await mount();
    expect(tree()).toContain('CONNECTED DATA');
    expect(tree()).not.toContain('™');
    await press(os === 'ios' ? 'Stop reading' : 'Disconnect');
    expect(screen.getByTestId('disconnect-sheet')).toBeOnTheScreen();
    expect(tree()).not.toContain('™');
    await connected.view.unmount();

    await mount(stoppedRepo());
    expect(tree()).toContain(STOPPED_TITLE);
    expect(tree()).not.toContain('™');
    await screen.unmount();
  }
});
