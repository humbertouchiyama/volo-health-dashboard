import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { FIXTURE } from '@/shared/labs/fixtures';
import { haptics } from '@/shared/motion/haptics';

import type { TodayActivity, TodayState } from '../../hooks/use-today';
import { radius } from '../score-map';
import { TodayView } from '../today-screen';

let mockProgress = 0;
let mockDraws = 0;

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
jest.mock('@/shared/motion/draw-in', () => {
  const { useState } = jest.requireActual('react');
  return {
    useDrawIn: () => {
      useState(() => void mockDraws++); // one count per draw instance
      return { get: () => mockProgress };
    },
  };
});
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { Pressable } = jest.requireActual('react-native');
  return { PressFeedback: (props: object) => createElement(Pressable, { ...props, accessibilityHint: 'press-feedback' }) };
});

const ACTIVITY: TodayActivity = { steps: 6482, zone2Today: 22, zone2Week: 95, sleepMinutes: 432, restingBpm: 56 };
const NONE: TodayActivity = { steps: null, zone2Today: null, zone2Week: null, sleepMinutes: null, restingBpm: null };
const model = (activity: TodayActivity) => ({ date: '2026-12-03', report: FIXTURE, activity, gap: null });
const ready = (activity: TodayActivity = ACTIVITY): TodayState => ({ status: 'ready', model: model(activity) });
const offline: TodayState = {
  status: 'offline',
  model: model(ACTIVITY),
  savedAt: '2026-12-03T07:40:00.000Z',
  activityReadAt: null,
  retry: () => {},
};

const BARS = ['steps', 'zone2', 'sleep'];
const FINAL_WIDTHS = ['81%', '63%', '90%'];

const view = (state: TodayState) => <TodayView state={state} />;
const show = async (state: TodayState = ready()) => render(view(state));

const viewport = (height: number) => fireEvent(screen.getByTestId('today-scroll'), 'layout', { nativeEvent: { layout: { height } } });
const blockTop = (y: number) => fireEvent(screen.getByTestId('today-activity'), 'layout', { nativeEvent: { layout: { y } } });
const scrollTo = (y: number) => fireEvent.scroll(screen.getByTestId('today-scroll'), { nativeEvent: { contentOffset: { y } } });
const see = async () => {
  await viewport(900);
  await blockTop(600);
};

const barStyle = (id: string) => StyleSheet.flatten(screen.getByTestId(`bar-${id}`).props.style);
const scales = () => BARS.map((id) => (barStyle(id).transform as { scaleX: number }[] | undefined)?.[0].scaleX);
const widths = () => BARS.map((id) => barStyle(id).width);

const hosts = (type: string) => screen.container.queryAll((node) => node.type === type);
const currentPolygon = () => hosts('RNSVGPath').filter((node) => node.props.fillOpacity === 0.14);
const nodes = () => hosts('RNSVGCircle').filter((node) => node.props.r === 4 || node.props.r === 6);
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

// Where each node and polygon corner ends up, rounded as the drawing rounds it.
const ENDS = FIXTURE.areas.map((area, i) => {
  const angle = -Math.PI / 2 + (i * Math.PI) / 4;
  const r = radius(area.scores[area.scores.length - 1]);
  return [180 + Math.cos(angle) * r, 180 + Math.sin(angle) * r];
});

function expectMapAt(progress: number) {
  const expected = ENDS.map(([x, y]) => [180 + (x - 180) * progress, 180 + (y - 180) * progress]);
  const [polygon, ...others] = currentPolygon();
  expect(others).toHaveLength(0);
  const corners = numbers(polygon.props.d);
  expect(corners).toHaveLength(16);
  expected.flat().forEach((value, i) => expect(Math.abs(corners[i] - value)).toBeLessThanOrEqual(0.051));
  const found = nodes();
  expect(found).toHaveLength(8);
  found.forEach((node, i) => {
    expect(Number(node.props.cx)).toBeCloseTo(expected[i][0], 6);
    expect(Number(node.props.cy)).toBeCloseTo(expected[i][1], 6);
  });
}

// Everything in the map that must not move: rings, spokes, previous polygon, labels, scores, centre.
function stillDrawing(): string {
  const moving = new Set([...currentPolygon(), ...nodes()]);
  const still = screen.container.queryAll((node) => node.type.startsWith('RNSVG') && !moving.has(node));
  expect(still.length).toBeGreaterThan(30);
  return JSON.stringify(still.map((node) => [node.type, { ...node.props, children: undefined }]));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockProgress = 0;
  mockDraws = 0;
  setMotionReduced(false);
});

test('AC 1 the Today controls have press feedback and keep their role, label, testID, style and press', async () => {
  await show();

  const profile = screen.getByRole('button', { name: 'Profile and settings' });
  expect(profile.props.accessibilityHint).toBe('press-feedback');
  expect(StyleSheet.flatten(profile.props.style)).toMatchObject({ width: 44, height: 44 });

  const sites = [
    { element: screen.getByRole('link', { name: 'Open' }), style: { minHeight: 44, gap: 4 }, push: '/area/liver' },
    { element: screen.getByTestId('mover-liver'), style: { paddingVertical: 14, borderBottomWidth: 1 }, push: '/area/liver' },
    { element: screen.getByTestId('mover-kidney'), style: { paddingVertical: 14, borderBottomWidth: 1 }, push: '/area/kidney' },
    { element: screen.getByRole('link', { name: 'All activity' }), style: { minHeight: 44, marginVertical: -12 }, push: '/activity' },
    ...BARS.map((id, i) => ({
      element: screen.getByTestId(`today-stat-${id}`),
      style: { flex: 1 },
      push: { pathname: '/activity', params: { metric: ['steps', 'heart', 'sleep'][i], at: expect.any(String) } },
    })),
    { element: screen.getByTestId('today-coaching'), style: { gap: 12, paddingVertical: 16 }, push: '/activity' },
  ];
  for (const { element, style, push } of sites) {
    expect(element.props.accessibilityHint).toBe('press-feedback');
    expect(element.props.accessibilityRole).toBe('link');
    expect(StyleSheet.flatten(element.props.style)).toMatchObject(style);
    jest.mocked(router.push).mockClear();
    await fireEvent.press(element);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith(push);
  }
  expect(screen.getByTestId('today-stat-steps').props.hitSlop).toEqual({ top: 16, bottom: 16 });
});

test('AC 2 AC 8 the score-map targets have no press feedback and call no haptics', async () => {
  await show();

  const targets = screen.getAllByRole('button').filter((b) => b.props.accessibilityLabel !== 'Profile and settings');
  expect(targets).toHaveLength(9);
  for (const target of targets) {
    expect(target.props.accessibilityHint).toBeUndefined();
    await fireEvent.press(target);
  }
  expect(haptics.tab).not.toHaveBeenCalled();
  expect(haptics.marker).not.toHaveBeenCalled();
});

test.each([0, 0.5, 1])('AC 3 at progress %s the current polygon and nodes grow from the centre', async (progress) => {
  mockProgress = progress;
  await show();

  expectMapAt(progress);
});

test('AC 3 nothing else in the map moves', async () => {
  const first = await show();
  const collapsed = stillDrawing();
  await first.unmount();

  mockProgress = 1;
  await show();

  expect(stillDrawing()).toBe(collapsed);
});

test('AC 4 no bar draws before the block is seen', async () => {
  await show();

  expect(widths()).toEqual(FINAL_WIDTHS);
  expect(scales()).toEqual([undefined, undefined, undefined]);
  expect(mockDraws).toBe(1); // the map
});

test.each([0, 0.5, 1])('AC 4 a seen bar scales from the left with progress %s and keeps its width', async (progress) => {
  mockProgress = progress;
  await show();
  await see();

  expect(widths()).toEqual(FINAL_WIDTHS);
  expect(scales()).toEqual([progress, progress, progress]);
  for (const id of BARS) expect(barStyle(id).transformOrigin).toBe('left');
  expect(mockDraws).toBe(4);
});

test('AC 4 AC 6 an empty bar waits for its value, and null and back starts no further draw', async () => {
  const { rerender } = await show(ready(NONE));
  await see();
  expect(widths()).toEqual(['0%', '0%', '0%']);
  expect(scales()).toEqual([undefined, undefined, undefined]);
  expect(mockDraws).toBe(1);

  await rerender(view(ready()));
  expect(widths()).toEqual(FINAL_WIDTHS);
  expect(scales()).toEqual([0, 0, 0]);
  expect(mockDraws).toBe(4);

  await rerender(view(ready(NONE)));
  expect(widths()).toEqual(['0%', '0%', '0%']);
  expect(scales()).toEqual([0, 0, 0]);
  await rerender(view(ready()));
  expect(mockDraws).toBe(4);
});

test('AC 6 picking an area, new values and scrolling away and back start no further draw', async () => {
  const { rerender } = await show();
  await see();
  expect(mockDraws).toBe(4);

  await fireEvent.press(screen.getByRole('button', { name: /^Kidney, 190/ }));
  await rerender(view(ready({ ...ACTIVITY, steps: 7000, zone2Week: 100, sleepMinutes: 400 })));
  await scrollTo(2000);
  await scrollTo(0);
  await see();

  expect(mockDraws).toBe(4);
});

test('AC 10 after ready, offline, ready what was drawn is final', async () => {
  const { rerender } = await show();
  await see();

  await rerender(view(offline));
  await rerender(view(ready()));

  expectMapAt(1);
  expect(widths()).toEqual(FINAL_WIDTHS);
  await see();
  expect(scales()).toEqual([1, 1, 1]);
});

test('AC 10 a bar not drawn before the swap still draws when seen', async () => {
  const { rerender } = await show(ready({ ...ACTIVITY, sleepMinutes: null }));
  await see();

  await rerender(view(offline));
  await rerender(view(ready()));
  await see();

  expect(scales()).toEqual([1, 1, 0]);
});

test('AC 10 a new screen mount draws again', async () => {
  const first = await show();
  await see();
  await first.unmount();

  await show();
  await see();

  expectMapAt(0);
  expect(scales()).toEqual([0, 0, 0]);
});

const UNSEEN = [undefined, undefined, undefined];

test.each([
  ['viewport first', () => viewport(900), () => blockTop(600)],
  ['block first', () => blockTop(600), () => viewport(900)],
])('AC 11 a tall screen sees the block from the two layouts, %s', async (_order, one, two) => {
  await show();

  await one();
  expect(scales()).toEqual(UNSEEN);
  await two();

  expect(scales()).toEqual([0, 0, 0]);
});

test('AC 11 a scroll that crosses the top sees the block, once and for good', async () => {
  await show();

  await viewport(600);
  await blockTop(600);
  expect(scales()).toEqual(UNSEEN);
  expect(screen.getByTestId('today-scroll').props.scrollEventThrottle).toBe(16);
  await scrollTo(1);

  expect(scales()).toEqual([0, 0, 0]);
  expect(screen.getByTestId('today-scroll').props.onScroll).toBeUndefined();
  await blockTop(5000);
  await viewport(100);
  expect(scales()).toEqual([0, 0, 0]);
});

test('AC 11 an earlier scroll offset counts when the layouts arrive late', async () => {
  await show();

  await scrollTo(300);
  await viewport(600);
  expect(scales()).toEqual(UNSEEN);
  await blockTop(800);

  expect(scales()).toEqual([0, 0, 0]);
});

test('AC 11 a later layout is checked again', async () => {
  await show();

  await viewport(600);
  await blockTop(900);
  expect(scales()).toEqual(UNSEEN);
  await blockTop(500);

  expect(scales()).toEqual([0, 0, 0]);
});

// Merge of volo-v3-fixes (#49) into volo-c1-f1: its gap line and saved banner meet the motion work.
test.each([
  ['ready', { status: 'ready', model: { ...model(NONE), gap: 'denied' } } as TodayState],
  ['offline', { ...offline, model: { ...model(ACTIVITY), gap: 'failed' } } as TodayState],
])('merge the %s health gap line has press feedback and opens Activity once', async (_name, state) => {
  await show(state);

  const line = screen.getByTestId('today-health-gap');
  expect(line.props.accessibilityHint).toBe('press-feedback');
  expect(line.props.accessibilityRole).toBe('link');
  expect(StyleSheet.flatten(line.props.style)).toMatchObject({ minHeight: 44 });
  await fireEvent.press(line);
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith('/activity');
  expect(haptics.tab).not.toHaveBeenCalled();
  expect(haptics.marker).not.toHaveBeenCalled();
});

test('merge a saved banner going away after Retry starts no further draw', async () => {
  const retry = jest.fn();
  const saved: TodayState = { status: 'ready', model: model(ACTIVITY), saved: { label: 'Couldn\'t update · showing what was saved on Dec 3', retry } };
  const { rerender } = await show(saved);
  await see();
  expect(mockDraws).toBe(4);

  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledTimes(1);
  await rerender(view(ready()));
  await see();

  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(mockDraws).toBe(4);
});

test('merge a gap line that appears and goes starts no further draw', async () => {
  const { rerender } = await show();
  await see();
  expect(mockDraws).toBe(4);

  await rerender(view({ status: 'ready', model: { ...model(ACTIVITY), gap: 'failed' } }));
  expect(screen.getByTestId('today-health-gap')).toBeOnTheScreen();
  await rerender(view(ready()));
  await see();

  expect(screen.queryByTestId('today-health-gap')).toBeNull();
  expect(mockDraws).toBe(4);
  expect(scales()).toEqual([0, 0, 0]);
});
