import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import Activity from '@/app/(tabs)/activity';
import Today from '@/app/(tabs)/index';
import Labs from '@/app/(tabs)/labs';
import Scores from '@/app/(tabs)/scores';
import TabsLayout from '@/app/(tabs)/_layout';
import RootLayout from '@/app/_layout';
import AgeRoute from '@/app/age';
import Connect from '@/app/connect';
import Connected from '@/app/connected';
import Importing from '@/app/importing';
import Manage from '@/app/manage';
import VisualState from '@/app/visual/[state]';

import { resetLaunchGate } from '@/features/connect/hooks/use-connect';
import { FakeSource } from '@/shared/health/fake-source';

// The real router and root layout; the layout builds its repository once, so it forwards to mockSource.
let mockSource: object;
jest.mock('@/shared/health/create-health-repository', () => {
  const { FakeSource } = jest.requireActual('@/shared/health/fake-source');
  const forward = (_target: object, key: string | symbol) => {
    const value = Reflect.get(mockSource, key);
    return typeof value === 'function' ? value.bind(mockSource) : value;
  };
  return { createHealthRepository: () => new Proxy(Object.create(FakeSource.prototype), { get: forward }) };
});
// The report answers at once.
jest.mock('@/shared/labs/create-labs-repository', () => {
  const { FIXTURE } = jest.requireActual('@/shared/labs/fixtures');
  return { createLabsRepository: () => ({ getReport: async () => ({ source: 'network', report: FIXTURE, savedAt: '' }) }) };
});
// No gc timers in the root client, so jest exits; each test starts with an empty cache.
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  class QueryClient extends actual.QueryClient {
    static made: QueryClient[] = [];
    constructor() {
      super({ defaultOptions: { queries: { gcTime: Infinity } } });
      QueryClient.made.push(this);
    }
  }
  return { ...actual, QueryClient };
});
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: jest.fn(() => [true, null]) }));
jest.mock('expo-splash-screen', () => ({
  ...jest.requireActual('expo-splash-screen'),
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Today,
  '(tabs)/scores': Scores,
  '(tabs)/activity': Activity,
  '(tabs)/labs': Labs,
  age: AgeRoute,
  connect: Connect,
  importing: Importing,
  connected: Connected,
  manage: Manage,
  'visual/[state]': VisualState,
};

// renderRouter runs on fake timers.
const settle = () => act(async () => void (await jest.advanceTimersByTimeAsync(50)));

beforeEach(() => {
  resetLaunchGate();
  (QueryClient as unknown as { made: { clear(): void }[] }).made.forEach((client) => client.clear());
  mockSource = new FakeSource();
});

async function open(url: string) {
  const app = await renderRouter(routes, { initialUrl: url });
  await settle();
  await settle();
  return app;
}

async function press(element: Parameters<typeof fireEvent.press>[0]) {
  await fireEvent.press(element);
  await settle();
  await settle();
}

const tab = (name: string) => screen.getByRole('tab', { name });
const isSelected = (name: string) => tab(name).props.accessibilityState.selected;

test('u3 AC 3 Back from VOLO Age returns to Scores on the VOLO Age segment', async () => {
  const app = await open('/scores');
  await press(tab('VOLO™ Age'));
  await press(screen.getByRole('button', { name: /^Liver, VOLO Age / }));
  expect(app.getPathname()).toBe('/age');

  await press(screen.getByRole('button', { name: 'Back' }));

  expect(app.getPathname()).toBe('/scores');
  expect(isSelected('VOLO™ Age')).toBe(true);
});

test('u3 AC 7 each tile tap selects its chart on a mounted Activity tab', async () => {
  const app = await open('/activity');
  expect(isSelected('Steps')).toBe(true);
  await press(tab('Today'));

  await press(screen.getByTestId('today-stat-sleep'));
  expect(app.getPathname()).toBe('/activity');
  expect(isSelected('Sleep')).toBe(true);

  await press(tab('Steps'));
  await press(tab('Today'));
  await press(screen.getByTestId('today-stat-sleep'));
  expect(isSelected('Sleep')).toBe(true);

  await press(tab('Today'));
  await press(screen.getByTestId('today-stat-zone2'));
  expect(isSelected('Heart')).toBe(true);
});

test('u3 AC 8 a manual chart choice survives the tab bar and All activity', async () => {
  const app = await open('/');
  await press(screen.getByTestId('today-stat-sleep'));
  await press(tab('Heart'));

  await press(tab('Today'));
  await press(tab('Activity'));
  expect(app.getPathname()).toBe('/activity');
  expect(isSelected('Heart')).toBe(true);

  await press(tab('Today'));
  await press(screen.getByRole('link', { name: 'All activity' }));
  expect(app.getPathname()).toBe('/activity');
  expect(isSelected('Heart')).toBe(true);
});
