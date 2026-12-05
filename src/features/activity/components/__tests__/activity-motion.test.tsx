import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform, StyleSheet } from 'react-native';

import { Colors } from '@/constants/theme';
import { FakeSource } from '@/shared/health/fake-source';
import { HealthRepositoryProvider } from '@/shared/health/repository-context';
import { haptics } from '@/shared/motion/haptics';

import type { ActivityView, Metric } from '../../hooks/use-activity';
import { ActivityScreen } from '../activity-screen';
import { MetricSection } from '../metric-chart';
import { SessionList } from '../session-list';
import { SleepNoData } from '../sleep-no-data';

let mockProgress = 0;
let mockDraws = 0;

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn(), useLocalSearchParams: () => ({}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('../../hooks/use-activity', () => ({
  useActivity: () => ({ status: 'error', message: 'Could not read.', retry: () => {} }),
}));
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
jest.mock('@/shared/motion/sliding-underline', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { SlidingUnderline: (props: object) => createElement(View, { ...props, testID: 'underline' }) };
});
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { Pressable } = jest.requireActual('react-native');
  return { PressFeedback: (props: object) => createElement(Pressable, { ...props, accessibilityHint: 'press-feedback' }) };
});

const metric: Metric = { kicker: 'TODAY', big: '1', unit: '', link: '', linked: false, sub: 'sub' };
const VIEW: ActivityView = {
  letters: ['F', 'S', 'S', 'M', 'T', 'W', 'T'],
  plan: null,
  steps: { ...metric, values: [1, 2, 3, 4, 5, 6, 7], goal: 8000 },
  heart: { ...metric, days: Array.from({ length: 7 }, () => ({ low: 50, high: 120, resting: 60 })), reference: 60 },
  sleep: { ...metric, segments: [{ row: 'deep', from: 0, to: 0.5 }], axis: ['23:00', '03:00', '07:00'] },
  sessions: [],
  noSleep: null,
};
const NO_SLEEP: ActivityView = { ...VIEW, noSleep: { types: 3, detail: 'detail' } };
const TABS = ['Steps', 'Heart', 'Sleep'];

const section = (props: { view?: ActivityView; metric?: string; at?: string } = {}) => (
  <MetricSection view={props.view ?? VIEW} os="android" metric={props.metric} at={props.at} />
);

const tab = (name: string) => screen.getByRole('tab', { name });
const layoutTabs = async () => {
  for (const [i, name] of TABS.entries())
    await fireEvent(tab(name), 'layout', { nativeEvent: { layout: { x: i * 60, y: i, width: 40 + i, height: 42 } } });
};
const borders = () => TABS.map((name) => StyleSheet.flatten(tab(name).props.style).borderBottomColor);
const underline = () => screen.queryByTestId('underline', { includeHiddenElements: true });
const underlineAt = (i: number) => ({ x: i * 60, y: i + 40, width: 40 + i, color: Colors.dark.accent });
const reveal = () => StyleSheet.flatten(screen.getByTestId('metric-reveal').props.style);

beforeEach(() => {
  jest.clearAllMocks();
  mockProgress = 0;
  mockDraws = 0;
  setMotionReduced(false);
});

test('AC 1 the source line has press feedback and still opens Manage', async () => {
  const client = new QueryClient();
  await render(
    <QueryClientProvider client={client}>
      <HealthRepositoryProvider repository={new FakeSource()}>
        <ActivityScreen os={Platform.OS} />
      </HealthRepositoryProvider>
    </QueryClientProvider>,
  );

  const link = screen.getByRole('link');
  expect(link.props.accessibilityHint).toBe('press-feedback');
  expect(link.props.accessibilityLabel).toMatch(/ ›$/);
  expect(StyleSheet.flatten(link.props.style)).toMatchObject({ minHeight: 32, flexDirection: 'row' });
  await fireEvent.press(link);
  expect(router.push).toHaveBeenCalledWith('/manage');
  client.clear();
});

test('AC 1 Log a session has press feedback', async () => {
  await render(<SessionList rows={[]} />);

  const log = screen.getByRole('button', { name: 'Log a session' });
  expect(log.props.accessibilityHint).toBe('press-feedback');
  expect(StyleSheet.flatten(log.props.style)).toMatchObject({ minHeight: 44, marginVertical: -12 });
  expect(log.props.onPress).toBeUndefined();
});

test('AC 1 Which devices work? has press feedback and still opens its answer', async () => {
  await render(<SleepNoData letters={VIEW.letters} os="android" detail="detail" />);

  const button = () => screen.getByRole('button', { name: 'Which devices work?' });
  expect(button().props.accessibilityHint).toBe('press-feedback');
  expect(StyleSheet.flatten(button().props.style)).toMatchObject({ height: 48, borderRadius: 6 });
  await fireEvent.press(button());
  expect(button()).toBeExpanded();
  expect(screen.getByText(/writes sleep to Health Connect works/)).toBeOnTheScreen();
});

test('AC 2 AC 8 the metric tabs have no press feedback and call no haptics', async () => {
  await render(section());

  for (const name of TABS) {
    expect(tab(name).props.accessibilityHint).toBeUndefined();
    await fireEvent.press(tab(name));
    expect(tab(name)).toBeSelected();
  }
  expect(haptics.tab).not.toHaveBeenCalled();
  expect(haptics.marker).not.toHaveBeenCalled();
});

test.each([
  [0, '0%'],
  [0.5, '50%'],
  [1, '100%'],
])('AC 5 at progress %s the chart is revealed to %s', async (progress, width) => {
  mockProgress = progress;
  await render(section());

  expect(reveal()).toMatchObject({ width, overflow: 'hidden' });
});

test.each(TABS)('AC 5 the %s chart sits inside the reveal', async (name) => {
  await render(section({ metric: name.toLowerCase() }));

  expect(screen.getByTestId('metric-reveal').queryAll((node) => node.props.accessibilityRole === 'image')).not.toHaveLength(0);
});

test('AC 5 the no-sleep view has no reveal', async () => {
  await render(section({ view: NO_SLEEP, metric: 'sleep' }));

  expect(screen.getByText('No data')).toBeOnTheScreen();
  expect(screen.queryByTestId('metric-reveal')).toBeNull();
});

test('AC 6 tabs and new requests start no further draw', async () => {
  const { rerender } = await render(section());
  expect(mockDraws).toBe(1);

  await fireEvent.press(tab('Heart'));
  await fireEvent.press(tab('Sleep'));
  await fireEvent.press(tab('Steps'));
  await rerender(section({ metric: 'heart', at: '1' }));
  await rerender(section({ view: NO_SLEEP, metric: 'sleep', at: '2' }));
  await rerender(section({ metric: 'steps', at: '3' }));

  expect(mockDraws).toBe(1);
});

test('AC 7 before layout the selected tab keeps its accent border and nothing else is drawn', async () => {
  await render(section({ metric: 'heart' }));

  expect(underline()).toBeNull();
  expect(borders()).toEqual(['transparent', Colors.dark.accent, 'transparent']);
});

test('AC 7 after layout the underline sits under the selected tab and follows it', async () => {
  const { rerender } = await render(section());
  await layoutTabs();

  expect(underline()?.props).toMatchObject(underlineAt(0));
  expect(borders()).toEqual(['transparent', 'transparent', 'transparent']);
  expect(underline()?.parent?.props.accessibilityRole).toBe('tablist');

  await fireEvent.press(tab('Sleep'));
  expect(underline()?.props).toMatchObject(underlineAt(2));

  await rerender(section({ metric: 'heart', at: '1' }));
  expect(underline()?.props).toMatchObject(underlineAt(1));
  expect(borders()).toEqual(['transparent', 'transparent', 'transparent']);
});
