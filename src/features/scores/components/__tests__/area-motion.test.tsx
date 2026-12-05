/** @jest-environment ./jest/time-zone-environment.js */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import { useEffect } from 'react';
import { BackHandler, Share, StyleSheet } from 'react-native';
import { GestureHandlerRootView, State } from 'react-native-gesture-handler';
import { createGestureController, fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { ReduceMotion, withTiming } from 'react-native-reanimated';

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
import { haptics } from '@/shared/motion/haptics';

import { AreaScreen } from '../area-screen';
import { shouldDismiss } from '../marker-panel';

let mockProgress = 1;
let mockDrawInstances = 0;

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn(), setParams: jest.fn(), dismissTo: jest.fn(), push: jest.fn() },
  useFocusEffect: jest.fn(),
  Redirect: () => null,
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { ...actual, __esModule: true, default: actual.default, withTiming: jest.fn(actual.withTiming) };
});
jest.mock('@/shared/motion/press-feedback', () => {
  const { Pressable } = jest.requireActual('react-native');
  return { PressFeedback: (props: object) => <Pressable {...props} nativeID="press-feedback" /> };
});
jest.mock('@/shared/motion/sliding-underline', () => {
  const { View } = jest.requireActual('react-native');
  return { SlidingUnderline: (props: object) => <View testID="underline" {...props} /> };
});
jest.mock('@/shared/motion/count-up', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    CountUp: ({ value, ...rest }: { value: number }) => (
      <Text testID="count-up" {...rest}>
        {value}
      </Text>
    ),
  };
});
jest.mock('@/shared/motion/draw-in', () => {
  const { useState } = jest.requireActual('react');
  const { useSharedValue } = jest.requireActual('react-native-reanimated');
  return {
    useDrawIn: () => {
      useState(() => ++mockDrawInstances);
      return useSharedValue(mockProgress);
    },
  };
});
jest.mock('@/shared/motion/haptics');

declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js

const clients: QueryClient[] = [];
let backHandlers: { press: () => unknown; remove: jest.Mock }[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  mockProgress = 1;
  mockDrawInstances = 0;
  jest.mocked(useFocusEffect).mockImplementation((effect) => useEffect(effect, [effect]));
  jest.mocked(router.canGoBack).mockReturnValue(true);
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, press) => {
    const remove = jest.fn();
    backHandlers.push({ press: press as () => unknown, remove });
    return { remove };
  });
});
afterEach(() => {
  jest.useRealTimers();
  clients.splice(0).forEach((client) => client.clear());
});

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
  return { go: (area: string) => view.rerender(wrap(area)) };
}

const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const row = (name: string) => button(new RegExp(`^${name}, `));
const panel = () => screen.queryByTestId('marker-panel');
const sheet = () => screen.getByTestId('marker-panel-sheet');
const scrim = () => screen.getByTestId('marker-panel-scrim');
const at = (translateY: number) => ({ transform: [{ translateY }] });
const translateY = (): number => {
  const { getAnimatedStyle } = jest.requireActual('react-native-reanimated');
  return getAnimatedStyle(sheet()).transform[0].translateY;
};
const layout = (node: Parameters<typeof fireEvent>[0], box: { x?: number; y?: number; width?: number; height: number }) =>
  fireEvent(node, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, ...box } } });
const pressBack = () =>
  act(async () => {
    expect(backHandlers.at(-1)!.press()).toBe(true);
  });
const closers: [string, () => Promise<unknown>][] = [
  ['Close', () => fireEvent.press(button('Close'))],
  ['the scrim', () => fireEvent.press(button('Close marker details'))],
  ['hardware back', async () => void (await pressBack())],
];
const noNavigation = () => {
  for (const call of [router.back, router.replace, router.push, router.dismissTo, router.setParams]) {
    expect(call).not.toHaveBeenCalled();
  }
};

// Opens Hemoglobin with motion on, a 400 high sheet, at rest.
async function openAtRest() {
  setMotionReduced(false);
  const view = await show();
  jest.useFakeTimers();
  await fireEvent.press(row('Hemoglobin'));
  await layout(sheet(), { height: 400 });
  await advance(400);
  expect(sheet()).toHaveAnimatedStyle(at(0));
  jest.mocked(withTiming).mockClear();
  return view;
}

const drag = () => getByGestureTestId('marker-panel-drag');
const release = (translationY: number, velocityY: number) =>
  act(async () => {
    fireGestureHandler(drag(), [
      { state: State.BEGAN, translationY: 0, velocityY: 0 },
      { state: State.ACTIVE, translationY: 0, velocityY: 0 },
      { state: State.ACTIVE, translationY, velocityY },
      { state: State.END, translationY, velocityY },
    ]);
  });

test.each(closers)('u2 AC 1 %s slides the panel in, then out, then removes it', async (_name, close) => {
  setMotionReduced(false);
  await show();
  jest.useFakeTimers();

  await fireEvent.press(row('Hemoglobin'));

  const start = translateY();
  expect(start).toBeGreaterThan(400);
  expect(withTiming).toHaveBeenLastCalledWith(0, expect.objectContaining({ duration: 250, reduceMotion: ReduceMotion.Never }));
  await advance(100);
  expect(translateY()).toBeGreaterThan(0);
  expect(translateY()).toBeLessThan(start);
  await layout(sheet(), { height: 400 });
  await advance(400);
  expect(sheet()).toHaveAnimatedStyle(at(0));
  expect(scrim()).toHaveAnimatedStyle({ opacity: 1 });
  const subscription = backHandlers.at(-1)!;
  jest.mocked(withTiming).mockClear();

  await close();

  expect(withTiming).toHaveBeenCalledTimes(1);
  expect(withTiming).toHaveBeenLastCalledWith(
    400,
    expect.objectContaining({ duration: 200, reduceMotion: ReduceMotion.Never }),
    expect.any(Function),
  );
  await advance(100);
  expect(panel()).toBeOnTheScreen();
  expect(translateY()).toBeGreaterThan(0);
  expect(translateY()).toBeLessThan(400);

  for (const [, again] of closers) await again();
  expect(withTiming).toHaveBeenCalledTimes(1);

  await advance(200);
  expect(panel()).toBeNull();
  expect(backHandlers).toHaveLength(1);
  expect(subscription.remove).toHaveBeenCalledTimes(1);
  noNavigation();
});

test('u2 AC 1 a drag update during the exit moves nothing', async () => {
  await openAtRest();
  const controller = createGestureController(drag());
  await act(async () => {
    controller.begin();
    controller.activate();
  });
  await fireEvent.press(button('Close'));
  await advance(100);

  await act(async () => controller.update({ translationY: 5 }));
  await advance(16);

  expect(translateY()).toBeGreaterThan(5);
  await advance(200);
  expect(panel()).toBeNull();
});

test.each(closers)('u2 AC 2 reduced motion opens at rest and %s removes the panel at once', async (_name, close) => {
  await show();
  jest.mocked(withTiming).mockClear();

  await fireEvent.press(row('Hemoglobin'));
  expect(sheet()).toHaveAnimatedStyle(at(0));
  expect(scrim()).toHaveAnimatedStyle({ opacity: 1 });

  await close();

  expect(panel()).toBeNull();
  expect(withTiming).not.toHaveBeenCalled();
});

test('u2 AC 2 reduced motion drags by hand, snaps back and closes at once', async () => {
  await show();
  jest.useFakeTimers();
  await fireEvent.press(row('Hemoglobin'));
  await layout(sheet(), { height: 400 });
  jest.mocked(withTiming).mockClear();

  await release(50, 0);
  await advance(16);
  expect(sheet()).toHaveAnimatedStyle(at(0));

  await release(200, 0);
  await advance(16);
  expect(panel()).toBeNull();
  expect(withTiming).not.toHaveBeenCalled();
});

test('u2 AC 2 reduced motion turning on mid entrance sets the panel to rest', async () => {
  setMotionReduced(false);
  const view = await show();
  jest.useFakeTimers();
  await fireEvent.press(row('Hemoglobin'));
  await advance(50);
  expect(translateY()).toBeGreaterThan(0);

  setMotionReduced(true);
  await view.go('lung');
  await advance(16);

  expect(sheet()).toHaveAnimatedStyle(at(0));
});

test.each([
  ['past a third of the height', 150, 0],
  ['flung down', 40, 900],
])('u2 AC 3 a drag released %s continues down and removes the panel', async (_name, translation, velocity) => {
  await openAtRest();

  await release(translation, velocity);
  await advance(50);

  expect(panel()).toBeOnTheScreen();
  expect(translateY()).toBeGreaterThan(translation);
  await advance(300);
  expect(panel()).toBeNull();
});

test.each([
  ['short and slow', 50, 0],
  ['flung back up', 200, -900],
])('u2 AC 3 a drag released %s leaves the panel at rest', async (_name, translation, velocity) => {
  await openAtRest();

  await release(translation, velocity);

  expect(withTiming).toHaveBeenLastCalledWith(0, expect.objectContaining({ duration: 200, reduceMotion: ReduceMotion.Never }));
  await advance(400);
  expect(panel()).toBeOnTheScreen();
  expect(sheet()).toHaveAnimatedStyle(at(0));
});

test('u2 AC 3 a cancelled drag leaves the panel', async () => {
  await openAtRest();
  const controller = createGestureController(drag());

  await act(async () => {
    controller.begin();
    controller.activate();
    controller.update({ translationY: 300 });
    controller.cancel({ translationY: 300, velocityY: 900 });
  });
  await advance(400);

  expect(panel()).toBeOnTheScreen();
  expect(sheet()).toHaveAnimatedStyle(at(0));
});

test('u2 AC 3 the drag is attached to the header region only', async () => {
  await show();
  await fireEvent.press(row('Hemoglobin'));
  const { handlerTag } = drag() as unknown as { handlerTag: number };

  let node = screen.getByRole('header', { name: 'Hemoglobin' });
  while (node.parent && !(node.props.handlerTags as number[] | undefined)?.includes(handlerTag)) node = node.parent;

  expect(node.props.handlerTags).toContain(handlerTag);
  expect(within(node).getByRole('button', { name: 'Close' })).toBeOnTheScreen();
  expect(within(node).queryByText('15.1')).toBeNull();
});

test.each([
  [134, 0, true],
  [133, 0, false],
  [1, 801, true],
  [1, 800, false],
  [200, -799, true],
  [200, -800, false],
  [0, 900, false],
  [-10, 900, false],
])('u2 AC 3 shouldDismiss(%s, %s) on a 400 high panel is %s', (translation, velocity, dismiss) => {
  expect(shouldDismiss(translation, velocity, 400)).toBe(dismiss);
});

test('u2 AC 4 an area change removes the panel at once and it stays closed', async () => {
  const view = await openAtRest();

  await view.go('heart');
  expect(panel()).toBeNull();
  expect(withTiming).not.toHaveBeenCalledWith(400, expect.anything(), expect.anything());

  await view.go('lung');
  await advance(400);
  expect(panel()).toBeNull();
});

const chip = (name: string) => screen.getByRole('tab', { name });
const chipBorder = (name: string) => StyleSheet.flatten(chip(name).props.style).borderBottomColor;
const underline = () => screen.getByTestId('underline');

test('u2 AC 6 the underline takes the selected chip box and the border steps aside', async () => {
  const view = await show('liver');
  expect(screen.queryByTestId('underline')).toBeNull();
  expect(chipBorder('Liver')).toBe(StatusColors.poor);

  await layout(chip('Kidney'), { x: 20, y: 48, width: 55, height: 48 });
  expect(screen.queryByTestId('underline')).toBeNull();
  await layout(chip('Liver'), { x: 20, y: 0, width: 40, height: 48 });

  expect(screen.getAllByTestId('underline')).toHaveLength(1);
  expect(underline().props).toMatchObject({ x: 20, y: 46, width: 40, color: StatusColors.poor });
  for (const tab of screen.getAllByRole('tab')) {
    expect(StyleSheet.flatten(tab.props.style).borderBottomColor).toBe('transparent');
  }
  expect(screen.getByTestId('area-chips').children.at(-1)).toBe(underline());

  await view.go('kidney');
  expect(underline().props).toMatchObject({ x: 20, y: 94, width: 55, color: StatusColors.marginal });
  expect(chipBorder('Kidney')).toBe('transparent');

  await layout(chip('Kidney'), { x: 31, y: 60, width: 70, height: 52 });
  expect(underline().props).toMatchObject({ x: 31, y: 110, width: 70 });
});

const lastScore = (id: string) => String(FIXTURE.areas.find((a) => a.id === id)!.scores.at(-1));

test('u2 AC 7 the score counts on the first area only and the charts draw in once', async () => {
  const view = await show('liver');
  expect(within(screen.getByTestId('area-content')).getByTestId('count-up')).toHaveTextContent('181');
  expect(screen.getAllByTestId('chart-cover')).toHaveLength(2);
  expect(screen.getAllByTestId('driver-bar')).toHaveLength(4);
  expect(mockDrawInstances).toBe(3);

  await view.go('kidney');
  expect(screen.queryByTestId('count-up')).toBeNull();
  expect(screen.getByText(lastScore('kidney'))).toBeOnTheScreen();

  await view.go('liver');
  expect(screen.queryByTestId('count-up')).toBeNull();
  expect(screen.getByText('181')).toBeOnTheScreen();
  expect(mockDrawInstances).toBe(3);
});

test('u2 AC 8 only a driver press calls the haptic', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  const view = await show('liver');

  await fireEvent.press(chip('Kidney'));
  await fireEvent.press(button('Back to scores'));
  await fireEvent.press(button('Share this with my doctor'));
  await fireEvent.press(screen.getAllByRole('link')[0]);
  expect(haptics.marker).not.toHaveBeenCalled();

  const names = ['ALT', 'Triglycerides', 'GGT', 'Albumin'];
  for (const [i, name] of names.entries()) {
    await fireEvent.press(row(name));
    expect(haptics.marker).toHaveBeenCalledTimes(i + 1);
    await fireEvent.press(button('See in Labs'));
    await closers[i % closers.length][1]();
    expect(panel()).toBeNull();
  }
  await view.go('kidney');

  expect(haptics.marker).toHaveBeenCalledTimes(names.length);
  expect(haptics.tab).not.toHaveBeenCalled();
  share.mockRestore();
});

test('u2 AC 9 the six targets use PressFeedback, chips and scrim do not', async () => {
  await show('liver');
  const feedback = (node: { props: Record<string, unknown> }) => node.props.nativeID === 'press-feedback';
  for (const node of [button('Back to scores'), row('ALT'), button('Share this with my doctor'), ...screen.getAllByRole('link')]) {
    expect(feedback(node)).toBe(true);
  }
  for (const tab of screen.getAllByRole('tab')) expect(feedback(tab)).toBe(false);

  await fireEvent.press(row('ALT'));

  expect(feedback(button('Close'))).toBe(true);
  expect(feedback(button('See in Labs'))).toBe(true);
  expect(feedback(button('Close marker details'))).toBe(false);
});

test.each([0, 0.5])('u2 AC 10 at draw progress %s bars and covers are part way', async (progress) => {
  mockProgress = progress;
  await show('liver');

  const bars = screen.getAllByTestId('driver-bar');
  const points = FIXTURE.areas.find((a) => a.id === 'liver')!.drivers.map((d) => d.points);
  expect(bars).toHaveLength(points.length);
  expect(points.some((p) => p < 0) && points.some((p) => p > 0)).toBe(true);
  bars.forEach((bar, i) => {
    expect(bar).toHaveAnimatedStyle({ transform: [{ scaleX: progress }] });
    expect(StyleSheet.flatten(bar.props.style).transformOrigin).toBe(points[i] < 0 ? 'right' : 'left');
  });
  const covers = screen.getAllByTestId('chart-cover');
  expect(covers).toHaveLength(2);
  for (const cover of covers) {
    expect(cover).toHaveAnimatedStyle({ transform: [{ scaleX: 1 - progress }] });
    expect(StyleSheet.flatten(cover.props.style).transformOrigin).toBe('right');
    expect(cover.props.pointerEvents).toBe('none');
  }
});

test('u2 AC 10 during a drag the sheet follows and the scrim fades', async () => {
  await openAtRest();
  const controller = createGestureController(drag());

  await act(async () => {
    controller.begin();
    controller.activate();
    controller.update({ translationY: 100 });
  });
  await advance(16);
  expect(sheet()).toHaveAnimatedStyle(at(100));
  expect(scrim()).toHaveAnimatedStyle({ opacity: 0.75 });

  await act(async () => controller.update({ translationY: -50 }));
  await advance(16);
  expect(sheet()).toHaveAnimatedStyle(at(0));
  expect(scrim()).toHaveAnimatedStyle({ opacity: 1 });
});

describe('u2 AC 11 west of UTC', () => {
  beforeAll(() => setTimeZone('America/Los_Angeles'));
  afterAll(() => setTimeZone(undefined));

  test('u2 AC 11 first-of-month draws keep their months with motion on', async () => {
    expect(new Date(2026, 7, 1).getTimezoneOffset()).toBe(420);
    setMotionReduced(false);
    const days = ['2026-02-01', '2026-05-01', '2026-08-01', '2026-11-01'];
    await show('lung', answering({ ...FIXTURE, tests: FIXTURE.tests.map((t, i) => ({ ...t, drawnOn: days[i] })) }));

    const tree = JSON.stringify(screen.toJSON());
    for (const month of ['FEB', 'MAY', 'AUG', 'NOV']) expect(tree).toContain(`"${month}"`);
    expect(screen.getByText(/SINCE AUG$/)).toBeOnTheScreen();

    jest.useFakeTimers();
    await fireEvent.press(row('Hemoglobin'));
    await advance(400);
    expect(screen.getByText('+0.1 VS AUG')).toBeOnTheScreen();
  });
});
