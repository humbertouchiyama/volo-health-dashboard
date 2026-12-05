import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { AccessibilityInfo, AppState, Platform, type AppStateStatus } from 'react-native';

import ActivityRoute from '@/app/(tabs)/activity';
import { memoryConnectionStore } from '@/shared/health/connection-store';
import { FakeSource } from '@/shared/health/fake-source';
import type { HealthRepository } from '@/shared/health/health-repository';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { HEALTH_DATA_TYPES, type HealthWeek, type HealthWeekResult } from '@/shared/health/types';
import { FIXTURE } from '@/shared/labs/fixtures';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import type { LabsRepository } from '@/shared/labs/labs-repository';
import type { LabsSnapshot } from '@/shared/labs/types';
import { resolveScenario, setActiveScenario } from '@/shared/visual/scenario';

import { buildActivityView, type ActivityInput, type PlanTargets } from '../../hooks/use-activity';
import { ActivityScreen } from '../activity-screen';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const SNAPSHOT: LabsSnapshot = { source: 'network', report: FIXTURE, savedAt: '2026-12-03T10:00:00.000Z' };
const FAILED = 'Something went wrong while reading your data. Nothing was changed. Try again.';
const FOOTER = 'Plans are suggestions linked to your scores, not medical advice. Check with your doctor before changing how hard you train.';
const HINT_ANDROID = 'Your phone counts steps on its own. Sleep needs a watch or ring that shares data with Health Connect.';
const HINT_IOS = 'Your iPhone counts steps on its own. Sleep needs an Apple Watch or another tracker that writes to Apple Health.';
const NOTE_ANDROID = 'Any watch or ring whose app writes sleep to Health Connect works. Look for a Health Connect sharing setting in that app.';
const NOTE_IOS = 'An Apple Watch, or any tracker whose app writes sleep to Apple Health, works. Look for an Apple Health sharing setting in that app.';
const DETAIL = 'Until then, Brain insights use blood markers only. Steps, workouts and heart rate are still syncing.';
const LINE_ANDROID = 'HEALTH CONNECT · 3 OF 4 TYPES';
const LINE_IOS = 'APPLE HEALTH · NO SLEEP DATA';
const NO_DATA_LINE = 'APPLE HEALTH · NO DATA SEEN';
const NO_DATA_TITLE = "We aren't seeing any Apple Health data";
const NO_DATA_COPY = [
  NO_DATA_LINE,
  NO_DATA_TITLE,
  "iPhone doesn't tell apps whether access is off or there's simply no data. If you expected data, check these:",
  '01',
  'Settings › Health › Data Access & Devices › Volo',
  '02',
  'Turn on Steps, Workouts, Heart Rate and Sleep',
  '03',
  'In the Health app, confirm your watch or phone is recording',
  'WHAT STILL WORKS',
  'VOLO Scores, VOLO Age and lab results',
  'Weekly plan paused · last data NONE',
  'Open Settings',
  'Check again',
];
const OPEN_FAILED = "Couldn't open Settings. Try again.";
const CHART = 'No sleep data recorded in the last 7 nights';
const STOPPED_TITLE = "Volo can't read your activity";

const clients: QueryClient[] = [];
const appStateHandlers = new Set<(state: AppStateStatus) => void>();
const focusHandlers = new Set<() => void>();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useFocusEffect).mockImplementation((effect) => {
    focusHandlers.add(() => void effect());
  });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    const listener = handler as (state: AppStateStatus) => void;
    appStateHandlers.add(listener);
    return { remove: () => void appStateHandlers.delete(listener) } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  appStateHandlers.clear();
  focusHandlers.clear();
  setActiveScenario(null);
  jest.restoreAllMocks();
});

type Scenario = 'ready' | 'empty' | 'noSleep';
const repo = (scenario: Scenario, over: Partial<HealthRepository> = {}) => Object.assign(new FakeSource({ scenario }), over);
const labsRepo = (): LabsRepository => ({ getReport: async () => SNAPSHOT });
const weekReads = (scenario: Scenario) => jest.fn((o: { age: number | null }) => new FakeSource({ scenario }).getWeek(o));

async function week(scenario: Scenario): Promise<HealthWeek> {
  const result: HealthWeekResult = await new FakeSource({ scenario }).getWeek({ age: 37 });
  if (result.status === 'permissionDenied') throw new Error('fixture');
  return result.data;
}

const TARGETS: PlanTargets = {
  stepsGoal: 8000,
  restingReference: 60,
  plan: [],
  metricLinks: { steps: [], heart: ['Heart'], sleep: ['Brain'] },
};
const noSleep = (data: HealthWeek, over: Partial<ActivityInput> = {}) =>
  buildActivityView({ week: data, granted: [...HEALTH_DATA_TYPES], targets: TARGETS, ...over }).noSleep;

async function mount(health: HealthRepository, ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={health}>
        <LabsRepositoryProvider repository={labsRepo()}>{ui}</LabsRepositoryProvider>
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );
}

const android = (health: HealthRepository) => mount(health, <ActivityScreen os="android" />);
const ios = (health: HealthRepository) => mount(health, <ActivityScreen os="ios" />);
const tree = () => JSON.stringify(screen.toJSON());
const ready = () => screen.findByText('SESSIONS');
const nothingSeen = () => screen.findByText(NO_DATA_TITLE);
const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const links = () => screen.queryAllByRole('link').map((link) => link.props.accessibilityLabel);
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const drawn = (id: string) => screen.queryAllByTestId(id).length;
const returnToApp = (how: 'focus' | 'active') =>
  act(async () => {
    if (how === 'focus') focusHandlers.forEach((handler) => handler());
    else appStateHandlers.forEach((handler) => handler('active'));
  });

describe('the partial state rules', () => {
  test('AC 1 all four granted with the design week counts three syncing types', async () => {
    expect(noSleep(await week('noSleep'))).toEqual({ types: 3, detail: DETAIL });
  });

  test('AC 3 heart rate counts only when granted and seen on some day', async () => {
    const data = await week('noSleep');
    const expected = { types: 2, detail: 'Until then, Brain insights use blood markers only. Steps and workouts are still syncing.' };

    expect(noSleep(data, { granted: ['steps', 'workouts', 'sleep'] })).toEqual(expected);
    expect(noSleep({ ...data, days: data.days.map((day) => ({ ...day, heart: null })) })).toEqual(expected);
    const oneDay = data.days.map((day, i) => (i === 0 ? day : { ...day, heart: null }));
    expect(noSleep({ ...data, days: oneDay })?.types).toBe(3);
  });

  test('AC 3 steps alone, and steps with heart rate', async () => {
    const data = await week('noSleep');

    expect(noSleep(data, { granted: ['steps'] })).toEqual({
      types: 1,
      detail: 'Until then, Brain insights use blood markers only. Steps are still syncing.',
    });
    expect(noSleep(data, { granted: ['steps', 'heartRate'] })?.detail).toContain('Steps and heart rate are still syncing.');
  });

  test('AC 3 without targets or sleep areas there is no Until then sentence', async () => {
    const data = await week('noSleep');
    const expected = { types: 3, detail: 'Steps, workouts and heart rate are still syncing.' };

    expect(noSleep(data, { targets: null })).toEqual(expected);
    expect(noSleep(data, { targets: { ...TARGETS, metricLinks: { ...TARGETS.metricLinks, sleep: [] } } })).toEqual(expected);
  });

  test('AC 3 two sleep areas are joined with and', async () => {
    const targets = { ...TARGETS, metricLinks: { ...TARGETS.metricLinks, sleep: ['Brain', 'Heart'] } };

    expect(noSleep(await week('noSleep'), { targets })?.detail).toMatch(/^Until then, Brain and Heart insights use/);
  });

  test('AC 4 it follows the 7-night count, not last night', async () => {
    const data = await week('noSleep');

    expect(noSleep({ ...data, sleepNights: 1 })).toBeNull();
    expect(noSleep({ ...data, sleepNights: 0 })).not.toBeNull();
    expect(noSleep(await week('ready'))).toBeNull();
  });

  test('AC 4 one day of steps is enough, even zero, and none is not', async () => {
    const data = await week('noSleep');
    const only = (steps: number | null) => ({ ...data, days: data.days.map((day, i) => ({ ...day, steps: i === 2 ? steps : null })) });

    expect(noSleep(only(0))).not.toBeNull();
    expect(noSleep(only(null))).toBeNull();
  });
});

describe('the partial screen', () => {
  test('AC 1 Android keeps the plan, sessions and footer and fills the Sleep tab', async () => {
    await android(repo('noSleep'));
    await ready();

    expectTexts(LINE_ANDROID, "THIS WEEK'S PLAN", 'Zone 2 ride', FOOTER, 'STEPS TODAY');
    expect(screen.queryByText(/SYNCED/)).toBeNull();
    expect(screen.getByRole('tab', { name: 'Steps' }).props.accessibilityState).toEqual({ selected: true });

    await tab('Sleep');

    expectTexts('SLEEP · LAST 7 NIGHTS', 'No data', HINT_ANDROID, DETAIL, 'Which devices work?');
    expectTexts("THIS WEEK'S PLAN", 'SESSIONS', FOOTER);
    expect(drawn('ghost-bar')).toBe(7);
    expect(screen.getByLabelText(CHART)).toBeOnTheScreen();
    expect(tree()).toContain('"NO SLEEP RECORDED"');
    expect(screen.queryByText(/LINKED TO BRAIN|SLEEP LAST NIGHT|No sleep recorded last night/)).toBeNull();
    expect(drawn('sleep-segment')).toBe(0);
    expect(tree()).not.toContain('"AWAKE"');
  });

  test('AC 1 the seven day letters sit under the bars, all in one muted colour', async () => {
    await android(repo('noSleep'));
    await ready();
    await tab('Sleep');

    const found: { text: string; fill: string }[] = [];
    type Node = { props?: { fill?: unknown; content?: unknown }; children?: Node[] | null };
    const walk = (node: Node, fill: string) => {
      const own = node.props?.fill ? JSON.stringify(node.props.fill) : fill;
      if (typeof node.props?.content === 'string') found.push({ text: node.props.content, fill: own });
      node.children?.forEach((child) => typeof child === 'object' && walk(child, own));
    };
    walk(screen.toJSON() as Node, '');
    const letters = found.filter((item) => item.text.length === 1);

    expect(letters.map((item) => item.text)).toEqual(['F', 'S', 'S', 'M', 'T', 'W', 'T']);
    expect(new Set(letters.map((item) => item.fill)).size).toBe(1);
  });

  test('AC 2 iOS says no sleep data and names the iPhone', async () => {
    await ios(repo('noSleep'));
    await ready();
    await tab('Sleep');

    expectTexts(LINE_IOS, HINT_IOS, DETAIL);
    expect(screen.queryByText(HINT_ANDROID)).toBeNull();
    expect(screen.queryByText(/TYPES/)).toBeNull();
  });

  test('AC 3 without heart data the line counts two', async () => {
    const data = await week('noSleep');
    const bare = { ...data, days: data.days.map((day) => ({ ...day, heart: null })) };
    await android(repo('noSleep', { getWeek: async () => ({ status: 'ok', data: bare }) }));
    await ready();
    await tab('Sleep');

    expectTexts('HEALTH CONNECT · 2 OF 4 TYPES', 'Until then, Brain insights use blood markers only. Steps and workouts are still syncing.');
  });

  test('AC 4 one night of sleep that was not last night keeps the v2 layout', async () => {
    const data = await week('noSleep');
    await android(repo('noSleep', { getWeek: async () => ({ status: 'ok', data: { ...data, sleepNights: 1 } }) }));
    await ready();
    await tab('Sleep');

    expectTexts('SLEEP LAST NIGHT', 'No sleep recorded last night', 'LINKED TO BRAIN');
    expect(screen.getByText(/SYNCED JUST NOW ›/)).toBeOnTheScreen();
    expect(drawn('ghost-bar')).toBe(0);
  });

  test.each([
    ['android', NOTE_ANDROID],
    ['ios', NOTE_IOS],
  ])('AC 5 on %s Which devices work? shows and hides a note, and opens nothing', async (os, note) => {
    const openSettings = jest.fn(async () => {});
    const getWeek = weekReads('noSleep');
    await mount(repo('noSleep', { openSettings, getWeek }), <ActivityScreen os={os} />);
    await ready();
    await tab('Sleep');
    expect(screen.queryByText(note)).toBeNull();

    await press('Which devices work?');
    expectTexts(note);
    await press('Which devices work?');

    expect(screen.queryByText(note)).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
    expect(openSettings).not.toHaveBeenCalled();
    expect(getWeek).toHaveBeenCalledTimes(1);
  });

  test.each(['focus', 'active'] as const)('AC 13 a return by %s with sleep removes the partial state', async (how) => {
    const getWeek = weekReads('noSleep');
    await android(repo('noSleep', { getWeek }));
    await ready();
    await tab('Sleep');
    expectTexts(LINE_ANDROID, 'No data');
    getWeek.mockImplementation((o) => new FakeSource().getWeek(o));

    await returnToApp(how);

    expect(await screen.findByText('SLEEP LAST NIGHT')).toBeOnTheScreen();
    expect(screen.queryByText(LINE_ANDROID)).toBeNull();
    expect(screen.queryByText('No data')).toBeNull();
    expect(drawn('ghost-bar')).toBe(0);
  });
});

describe('iPhone with no data', () => {
  test('AC 6 an empty week on iOS is the no-data view alone', async () => {
    await ios(repo('empty'));
    await nothingSeen();

    expect(screen.getByRole('header', { name: 'Activity' })).toBeOnTheScreen();
    expectTexts(...NO_DATA_COPY);
    expect(screen.queryByText(/SESSIONS|THIS WEEK'S PLAN|SYNCED/)).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByText(OPEN_FAILED)).toBeNull();
  });

  test('AC 6 the same empty week on Android keeps the v2 layout', async () => {
    await android(repo('empty'));
    await ready();

    expectTexts("THIS WEEK'S PLAN", 'No steps in the last 7 days');
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.queryByText(NO_DATA_TITLE)).toBeNull();
    expect(screen.queryByText(/TYPES/)).toBeNull();
  });

  test('AC 7 Open Settings opens them once and says nothing', async () => {
    const openSettings = jest.fn(async () => {});
    await ios(repo('empty', { openSettings }));
    await nothingSeen();

    await press('Open Settings');

    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(OPEN_FAILED)).toBeNull();
  });

  test('AC 7 a rejection reads access again and shows our line, never the native text', async () => {
    const openSettings = jest.fn(async () => {}).mockRejectedValueOnce(new Error('MARKER'));
    const getAccess = jest.fn(() => new FakeSource().getAccess());
    await mount(repo('empty', { openSettings, getAccess }), <ActivityRoute />);
    await nothingSeen();
    const before = getAccess.mock.calls.length;

    await press('Open Settings');

    expect(await screen.findByText(OPEN_FAILED)).toBeOnTheScreen();
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(getAccess.mock.calls.length).toBeGreaterThan(before);
    expect(tree()).not.toContain('MARKER');

    await press('Open Settings');

    expect(screen.queryByText(OPEN_FAILED)).toBeNull();
  });

  test.each(['a return to the app', 'Check again'])('a failed open is forgotten on %s', async (how) => {
    await ios(repo('empty', { openSettings: async () => Promise.reject(new Error('MARKER')) }));
    await nothingSeen();
    await press('Open Settings');
    await screen.findByText(OPEN_FAILED);

    if (how === 'Check again') await press('Check again');
    else await returnToApp('active');

    expect(screen.queryByText(OPEN_FAILED)).toBeNull();
    await waitFor(() => expect(button('Check again')).toBeEnabled());
  });

  test('AC 8 Check again reads, waits, keeps the view when still empty, and shows data when found', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    let answer: (result: HealthWeekResult) => void = () => {};
    const getWeek = weekReads('empty');
    const getAccess = jest.fn(() => new FakeSource().getAccess());
    await mount(repo('empty', { getWeek, getAccess }), <ActivityRoute />);
    await nothingSeen();
    const accessReads = getAccess.mock.calls.length;
    expect(button('Check again')).toBeEnabled();
    getWeek.mockImplementationOnce(() => new Promise<HealthWeekResult>((resolve) => (answer = resolve)));

    await press('Check again');

    await waitFor(() => expect(button('Check again')).toBeDisabled());
    expect(getWeek).toHaveBeenCalledTimes(2);
    // Every health query: the gate's access and the granted types.
    expect(getAccess.mock.calls.length).toBe(accessReads + 2);

    const empty = await new FakeSource({ scenario: 'empty' }).getWeek({ age: 37 });
    await act(async () => answer(empty));

    await waitFor(() => expect(button('Check again')).toBeEnabled());
    expectTexts(...NO_DATA_COPY);
    getWeek.mockImplementation((o) => new FakeSource().getWeek(o));

    await press('Check again');

    expect(await ready()).toBeOnTheScreen();
    expect(screen.queryByText(NO_DATA_TITLE)).toBeNull();
  });

  test('AC 14 the last data date is that calendar day', async () => {
    await ios(repo('empty', { getLastDataDate: () => '2026-11-26' }));
    await nothingSeen();

    expectTexts('Weekly plan paused · last data NOV 26');
  });
});

describe('the way to Manage', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));
  const target = (os: string) => (os === 'ios' ? { pathname: '/manage', params: { platform: 'ios' } } : '/manage');

  test.each([
    ['the synced line', 'ready', 'android', 'HEALTH CONNECT · SYNCED JUST NOW ›'],
    ['the partial line', 'noSleep', 'android', LINE_ANDROID],
    ['the iOS partial line', 'noSleep', 'ios', LINE_IOS],
    ['the no-data line', 'empty', 'ios', NO_DATA_LINE],
  ] as const)('AC 9 u11 AC 1 %s opens Manage', async (_name, scenario, os, line) => {
    await mount(repo(scenario), <ActivityScreen os={os} />);

    await fireEvent.press(await screen.findByRole('link', { name: line }));

    expect(links()).toEqual([line]);
    expect(jest.mocked(router.push).mock.calls).toEqual([[target(os)]]);
  });

  test.each([
    ['android', 'HEALTH CONNECT ›'],
    ['ios', 'APPLE HEALTH ›'],
  ])('AC 9 the %s read-error view has its own line', async (os, line) => {
    await mount(repo('ready', { getWeek: async () => Promise.reject(new Error('MARKER')) }), <ActivityScreen os={os} />);
    await screen.findByText(FAILED);

    expectTexts(line);
    await fireEvent.press(screen.getByRole('link', { name: line }));

    expect(jest.mocked(router.push).mock.calls).toEqual([[target(os)]]);
  });

  test.each([
    ['denied', { getAccess: async () => ({ status: 'denied' as const }) }, STOPPED_TITLE],
    ['not installed', { getAccess: async () => ({ status: 'notInstalled' as const }) }, 'Health Connect needs installing'],
    ['unsupported', { getAccess: async () => ({ status: 'unsupported' as const }) }, "Apple Health isn't available"],
    ['gate error', { getAccess: async () => Promise.reject(new Error('MARKER')) }, FAILED],
  ])('AC 9 the %s view has no link', async (_name, over, text) => {
    await mount(repo('ready', over), <ActivityRoute />);
    await screen.findByText(text);

    expect(links()).toEqual([]);
  });
});

describe('dev-only iOS render', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  test('AC 10 platform=ios on the route shows the iOS copy', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    await mount(repo('empty'), <ActivityRoute />);

    expect(await nothingSeen()).toBeOnTheScreen();
  });

  test('AC 10 without the param the Android copy shows', async () => {
    await mount(repo('noSleep'), <ActivityRoute />);
    await ready();

    expectTexts(LINE_ANDROID);
  });

  test('AC 10 an explicit os wins over the param', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    await android(repo('noSleep'));
    await ready();

    expectTexts(LINE_ANDROID);
  });

  test('AC 10 a release build ignores platform=ios', async () => {
    const dev = globalThis as unknown as { __DEV__: boolean };
    jest.mocked(useLocalSearchParams).mockReturnValue({ platform: 'ios' });
    dev.__DEV__ = false;
    try {
      await mount(repo('noSleep'), <ActivityScreen />);
      await ready();

      expectTexts(LINE_ANDROID);
    } finally {
      dev.__DEV__ = true;
    }
  });
});

describe('visual states', () => {
  test('AC 11 the three states resolve to Activity', () => {
    const online = { network: 'online' };
    const iosRoute = { pathname: '/activity', params: { platform: 'ios' } };

    expect(resolveScenario('activity-no-sleep', true)).toEqual({ route: '/activity', flags: { ...online, health: 'noSleep' } });
    expect(resolveScenario('activity-no-sleep-ios', true)).toEqual({ route: iosRoute, flags: { ...online, health: 'noSleep' } });
    expect(resolveScenario('activity-ios-nodata', true)).toEqual({ route: iosRoute, flags: { ...online, health: 'empty' } });
  });

  test('AC 11 the noSleep week is the ready week without sleep', async () => {
    const source = new FakeSource({ scenario: 'noSleep' });

    expect(await source.getWeek({ age: 37 })).toEqual({ status: 'ok', data: { ...(await week('ready')), sleep: null, sleepNights: 0 } });
    expect(await source.getHistoryCount('sleep')).toEqual({ status: 'empty' });
    expect(await source.getHistoryCount('steps')).toEqual({ status: 'ok', data: 30 });
  });
});

describe('a stopped connection', () => {
  test.each([
    ['android', 'noSleep'],
    ['android', 'empty'],
    ['ios', 'noSleep'],
    ['ios', 'empty'],
  ] as const)('AC 12 on %s with a %s fake only the no-access view shows', async (os, scenario) => {
    jest.replaceProperty(Platform, 'OS', os);
    await mount(new FakeSource({ scenario, store: memoryConnectionStore({ stopped: true }) }), <ActivityRoute />);

    expect(await screen.findByText(STOPPED_TITLE)).toBeOnTheScreen();
    expect(screen.queryByText(/TYPES|NO SLEEP DATA|NO DATA SEEN|SLEEP · LAST 7 NIGHTS/)).toBeNull();
    expect(screen.queryByText(NO_DATA_TITLE)).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(links()).toEqual([`${os === 'ios' ? 'APPLE HEALTH' : 'HEALTH CONNECT'} · DISCONNECTED ›`]);
  });
});
