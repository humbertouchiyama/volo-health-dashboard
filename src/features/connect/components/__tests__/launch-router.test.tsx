import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

import Activity from '@/app/(tabs)/activity';
import Today from '@/app/(tabs)/index';
import Labs from '@/app/(tabs)/labs';
import Scores from '@/app/(tabs)/scores';
import TabsLayout from '@/app/(tabs)/_layout';
import RootLayout from '@/app/_layout';
import Connect from '@/app/connect';
import Connected from '@/app/connected';
import Importing from '@/app/importing';
import Manage from '@/app/manage';
import VisualState from '@/app/visual/[state]';

import { memoryConnectionStore } from '@/shared/health/connection-store';
import { FakeSource } from '@/shared/health/fake-source';

import { resetLaunchGate } from '../../hooks/use-connect';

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
  mockSource = new FakeSource({ scenario: 'permissionDenied' });
});

test('AC 4 AC 13 opening on Today shows Connect once, and Not now ends on the blocked tab', async () => {
  const app = await renderRouter(routes, { initialUrl: '/' });
  await settle();
  expect(app.getPathname()).toBe('/connect');

  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
  await settle();
  expect(app.getPathname()).toBe('/activity');
  expect(screen.getByText('WHAT STILL WORKS')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('tab', { name: 'Today' }));
  await settle();
  expect(app.getPathname()).toBe('/');
});

// Starts off Today: the root client already holds an answer, which a real process start never does.
test('AC 2 AC 7 AC 11 from the blocked tab on iOS, connecting imports, shows Done, lands on Today and unblocks', async () => {
  const app = await renderRouter(routes, { initialUrl: '/activity' });
  await settle();
  expect(app.getPathname()).toBe('/activity');

  await fireEvent.press(screen.getByRole('button', { name: 'Connect Apple Health' }));
  await settle();
  expect(app.getPathname()).toBe('/connect');
  await fireEvent.press(screen.getByRole('button', { name: 'Continue with Apple Health' }));
  await settle();
  await fireEvent.press(screen.getByRole('button', { name: 'Continue to Apple Health' }));
  await settle();
  await settle();
  expect(app.getPathname()).toBe('/connected');

  await fireEvent.press(screen.getByRole('button', { name: 'See my plan' }));
  await settle();
  expect(app.getPathname()).toBe('/');

  await fireEvent.press(screen.getByRole('tab', { name: 'Activity' }));
  await settle();
  expect(app.getPathname()).toBe('/activity');
  expect(screen.queryByText('WHAT STILL WORKS')).toBeNull();
  expect(screen.getByText('STEPS TODAY')).toBeOnTheScreen();
});

test('u11 the real /manage route shows Manage when connected', async () => {
  mockSource = new FakeSource();
  await renderRouter(routes, { initialUrl: '/manage' });
  await settle();

  expect(screen.getByText('CONNECTED DATA')).toBeOnTheScreen();
  expect(screen.getByText('VOLO ASKS FOR · 6 TYPES · READ ONLY')).toBeOnTheScreen(); // jest-expo runs as iOS
});

test('u11 AC 12 /manage without access returns to Activity', async () => {
  const app = await renderRouter(routes, { initialUrl: '/manage' });
  await settle();
  await settle();

  expect(app.getPathname()).toBe('/activity');
});

test('u11 AC 17 stopped at launch on Today does not open Connect', async () => {
  mockSource = new FakeSource({ store: memoryConnectionStore({ stopped: true }) });
  const app = await renderRouter(routes, { initialUrl: '/' });
  await settle();
  await settle();

  expect(app.getPathname()).toBe('/');
});
