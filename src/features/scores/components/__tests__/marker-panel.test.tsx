/** @jest-environment ./jest/time-zone-environment.js */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import { useEffect } from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { StatusColors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { LabsApiClient } from '@/shared/labs/api-client';
import { createFakeTransport, FAKE_BASE_URL } from '@/shared/labs/fake-transport';
import { FIXTURE } from '@/shared/labs/fixtures';
import { createMemoryLabsCache } from '@/shared/labs/labs-cache';
import { LabsRepositoryProvider } from '@/shared/labs/labs-context';
import { createRepository, type LabsRepository } from '@/shared/labs/labs-repository';
import type { LabsReport } from '@/shared/labs/types';

import { AreaScreen } from '../area-screen';

jest.mock('expo-router', () => {
  const { useEffect: effectHook } = jest.requireActual('react');
  return {
    router: { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn(), setParams: jest.fn(), dismissTo: jest.fn(), push: jest.fn() },
    useFocusEffect: jest.fn((effect) => effectHook(effect, [effect])),
    Redirect: () => null,
  };
});
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

const clients: QueryClient[] = [];
let backHandlers: { press: () => unknown; remove: jest.Mock }[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useFocusEffect).mockImplementation((effect) => useEffect(effect, [effect]));
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, press) => {
    const remove = jest.fn();
    backHandlers.push({ press: press as () => unknown, remove });
    return { remove };
  });
});
afterEach(() => clients.splice(0).forEach((client) => client.clear()));

const fakeRepository = (): LabsRepository =>
  createRepository({
    client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
    cache: createMemoryLabsCache(),
    now: () => new Date(2026, 11, 3, 7, 40),
  });
const answering = (report: LabsReport): LabsRepository => ({
  getReport: async () => ({ source: 'network', report, savedAt: '2026-12-03T07:40:00.000Z' }),
});

async function show(id = 'lung', repository: LabsRepository = fakeRepository()) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  clients.push(client);
  const health = new FakeSource();
  const wrap = (area: string) => (
    <GestureHandlerRootView>
      <QueryClientProvider client={client}>
        <HealthRepositoryProvider repository={health}>
          <LabsRepositoryProvider repository={repository}>
            <AreaScreen id={area} />
          </LabsRepositoryProvider>
        </HealthRepositoryProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
  const view = await render(wrap(id));
  await screen.findByText("WHAT'S DRIVING IT · POINTS");
  return { go: (area: string) => view.rerender(wrap(area)), unmount: () => view.unmount() };
}

const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}, `) });
const open = (name: string) => fireEvent.press(row(name));
const panel = () => screen.queryByTestId('marker-panel');
const seeInLabs = () => screen.queryByRole('button', { name: 'See in Labs' });
const expectTexts = (...texts: string[]) => {
  for (const text of texts) expect(screen.getByText(text)).toBeOnTheScreen();
};
const color = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;
const noNavigation = () => {
  for (const call of Object.values(router)) expect(call).not.toHaveBeenCalled();
};

test('u5 AC 1 the Hemoglobin row opens a panel with its marker and navigates nowhere', async () => {
  await show();
  expect(panel()).toBeNull();

  await open('Hemoglobin');

  expect(panel()).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: 'Hemoglobin' })).toBeOnTheScreen();
  expectTexts(
    '15.1',
    'g/dL',
    'OPTIMAL 13.5–17.5 · IN RANGE',
    '+0.1 VS AUG',
    'The protein in red blood cells that carries oxygen.',
    'Raises your Lung score by 8 points.',
    'See in Labs',
  );
  expect(color('15.1')).toBe(StatusColors.excellent);
  expect(color('IN RANGE')).toBe(StatusColors.excellent);
  noNavigation();
});

test('u5 AC 2 ApoB on Heart is high, in the critical color', async () => {
  await show('heart');

  await open('ApoB');

  expectTexts('98', 'OPTIMAL <80 · HIGH', '+3 VS AUG', 'Lowers your Heart score by 6 points.');
  expect(color('98')).toBe(StatusColors.poor);
  expect(color('HIGH')).toBe(StatusColors.poor);
});

test.each([
  ['Close', () => fireEvent.press(screen.getByRole('button', { name: 'Close' }))],
  ['the scrim', () => fireEvent.press(screen.getByRole('button', { name: 'Close marker details' }))],
  [
    'hardware back',
    () =>
      act(() => {
        expect(backHandlers.at(-1)!.press()).toBe(true);
      }),
  ],
])('u5 AC 3 %s removes the panel and its back subscription', async (_name, close) => {
  await show();
  expect(backHandlers).toHaveLength(0);
  await open('Hemoglobin');
  expect(BackHandler.addEventListener).toHaveBeenLastCalledWith('hardwareBackPress', expect.any(Function));
  const subscription = backHandlers.at(-1)!;
  expect(subscription.remove).not.toHaveBeenCalled();

  await close();

  expect(panel()).toBeNull();
  expect(subscription.remove).toHaveBeenCalledTimes(1);
  expect(backHandlers).toHaveLength(1);
  noNavigation();
});

test('u5 AC 3 a blur removes the back subscription and leaves the panel', async () => {
  let blur: (() => void) | undefined;
  jest.mocked(useFocusEffect).mockImplementation((effect) =>
    useEffect(() => {
      const cleanup = effect();
      blur = cleanup as () => void;
      return cleanup;
    }, [effect]),
  );
  await show();
  await open('Hemoglobin');
  const subscription = backHandlers.at(-1)!;

  await act(() => blur!());

  expect(subscription.remove).toHaveBeenCalled();
  expect(panel()).toBeOnTheScreen();
});

test('u5 AC 4 See in Labs pushes the focused view and keeps the panel', async () => {
  await show();
  await open('Hemoglobin');

  await fireEvent.press(seeInLabs()!);

  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith({ pathname: '/labs-focus', params: { marker: 'hemoglobin', from: 'lung' } });
  expect(router.dismissTo).not.toHaveBeenCalled();
  expect(panel()).toBeOnTheScreen();
});

test('u5 AC 5 an area change closes the panel, and the content behind is hidden while it is open', async () => {
  const view = await show();
  expect(screen.getByRole('tab', { name: 'Lung' })).toBeOnTheScreen();
  await open('hs-CRP');
  expect(screen.queryByRole('tab', { name: 'Lung' })).toBeNull();
  const content = screen.getByTestId('area-content', { includeHiddenElements: true });
  expect(content.props.accessibilityElementsHidden).toBe(true);
  expect(content.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(panel()!.props.accessibilityViewIsModal).toBe(true);

  await view.go('heart');

  expect(panel()).toBeNull();
  expect(row('hs-CRP')).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'Heart' })).toBeOnTheScreen();

  await view.go('lung');
  expect(panel()).toBeNull();
});

test('u5 AC 6 a driver without a marker shows its own reading and effect only', async () => {
  await show('lung', answering({ ...FIXTURE, markers: FIXTURE.markers.filter((marker) => marker.name !== 'Hemoglobin') }));

  await open('Hemoglobin');

  expect(screen.getByRole('header', { name: 'Hemoglobin' })).toBeOnTheScreen();
  expectTexts('15.1', 'g/dL', 'Raises your Lung score by 8 points.');
  expect(color('15.1')).toBe('#EDEDEF');
  expect(screen.queryByText(/OPTIMAL/)).toBeNull();
  expect(screen.queryByText(/VS |NO CHANGE|FIRST TEST/)).toBeNull();
  expect(screen.queryByText('The protein in red blood cells that carries oxygen.')).toBeNull();
  expect(seeInLabs()).toBeNull();
});

describe('u5 AC 7 west of UTC', () => {
  beforeAll(() => setTimeZone('America/Los_Angeles'));
  afterAll(() => setTimeZone(undefined));

  test('u5 AC 7 first-of-month draws keep their month in the change', async () => {
    expect(new Date(2026, 7, 1).getTimezoneOffset()).toBe(420);
    const days = ['2026-02-01', '2026-05-01', '2026-08-01', '2026-11-01'];
    await show('lung', answering({ ...FIXTURE, tests: FIXTURE.tests.map((t, i) => ({ ...t, drawnOn: days[i] })) }));

    await open('Hemoglobin');

    expectTexts('+0.1 VS AUG');
  });
});

test('u5 AC 8 every fixture driver opens a panel with a range line and See in Labs', async () => {
  for (const area of FIXTURE.areas) {
    const view = await show(area.id);
    for (const { marker } of area.drivers) {
      await open(marker);
      expect(screen.getByRole('header', { name: marker })).toBeOnTheScreen();
      expect(screen.getByText(/^OPTIMAL .+ · (IN RANGE|HIGH|LOW)$/)).toBeOnTheScreen();
      expect(seeInLabs()).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    }
    await view.unmount();
  }
});

test.each([
  [1, 'Raises your Lung score by 1 point.'],
  [-1, 'Lowers your Lung score by 1 point.'],
])('u5 AC 9 a driver of %s reads point', async (points, effect) => {
  const areas = FIXTURE.areas.map((area) =>
    area.id === 'lung' ? { ...area, drivers: area.drivers.map((driver) => ({ ...driver, points })) } : area,
  );
  await show('lung', answering({ ...FIXTURE, areas }));

  await open('Hemoglobin');

  expectTexts(effect);
});

test('u5 AC 9 a single test reads FIRST TEST and nothing shows NaN', async () => {
  const report: LabsReport = {
    ...FIXTURE,
    tests: FIXTURE.tests.slice(-1),
    areas: FIXTURE.areas.map((area) => ({ ...area, scores: area.scores.slice(-1) })),
    markers: FIXTURE.markers.map((marker) => ({ ...marker, values: marker.values.slice(-1) })),
  };
  await show('lung', answering(report));

  await open('Hemoglobin');

  expectTexts('15.1', 'FIRST TEST');
  expect(JSON.stringify(screen.toJSON())).not.toContain('NaN');
});
