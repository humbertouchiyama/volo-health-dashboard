import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';

import { haptics } from '@/shared/motion/haptics';

import { StackTabBar, TabBar } from '../tab-bar';

jest.mock('expo-router', () => ({ router: { dismissTo: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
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

const NAMES = [
  ['index', 'Today'],
  ['scores', 'Scores'],
  ['activity', 'Activity'],
  ['labs', 'Labs'],
];
const emit = jest.fn(() => ({ defaultPrevented: false }));
const navigateToTab = jest.fn();

function bar(index: number) {
  const props = {
    state: { index, routes: NAMES.map(([name]) => ({ key: `${name}-1`, name })) },
    descriptors: Object.fromEntries(NAMES.map(([name, title]) => [`${name}-1`, { options: { title } }])),
    emitter: { emit },
    navigateToTab,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  } as unknown as BottomTabBarProps;
  return <TabBar {...props} />;
}

const tab = (name: string) => screen.getByRole('tab', { name });
const layout = (name: string, x: number, width: number) =>
  fireEvent(tab(name), 'layout', { nativeEvent: { layout: { x, y: 0, width, height: 57 } } });
const underlines = () => screen.queryAllByTestId('underline', { includeHiddenElements: true });
const underline = () => {
  expect(underlines()).toHaveLength(1);
  return underlines()[0].props;
};

beforeEach(() => jest.clearAllMocks());

test('AC 1 another tab gives one haptic and navigates', async () => {
  await render(bar(0));

  await fireEvent.press(tab('Scores'));

  expect(haptics.tab).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'scores-1', canPreventDefault: true });
  expect(navigateToTab).toHaveBeenCalledWith('scores-1');
  expect(haptics.marker).not.toHaveBeenCalled();
});

test('AC 1 the selected tab gives one haptic and stays', async () => {
  await render(bar(0));

  await fireEvent.press(tab('Today'));

  expect(haptics.tab).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(navigateToTab).not.toHaveBeenCalled();
  expect(haptics.marker).not.toHaveBeenCalled();
});

test.each(['Today', 'Labs'])('AC 1 the stack bar gives one haptic on %s', async (name) => {
  await render(<StackTabBar current="labs" />);

  await fireEvent.press(tab(name));

  expect(haptics.tab).toHaveBeenCalledTimes(1);
  expect(router.dismissTo).toHaveBeenCalledWith(name === 'Today' ? '/' : '/labs');
  expect(haptics.marker).not.toHaveBeenCalled();
});

test('AC 2 one underline follows the selected tab, whatever the event order', async () => {
  const view = await render(bar(1));
  expect(underlines()).toHaveLength(0);

  await layout('Labs', 280, 90);
  await layout('Today', 8, 92);
  expect(underlines()).toHaveLength(0);

  await layout('Scores', 100, 90);
  expect(underline()).toMatchObject({ x: 100, y: 0, width: 90 });
  expect(underline().color).toEqual(expect.any(String));

  await view.rerender(bar(3));
  expect(underline()).toMatchObject({ x: 280, y: 0, width: 90 });

  await layout('Labs', 300, 96);
  expect(underline()).toMatchObject({ x: 300, y: 0, width: 96 });

  await view.rerender(bar(0));
  expect(underline()).toMatchObject({ x: 8, y: 0, width: 92 });
});

test('AC 2 the stack bar underlines Labs once measured', async () => {
  await render(<StackTabBar current="labs" />);
  expect(underlines()).toHaveLength(0);

  await layout('Labs', 280, 90);

  expect(underline()).toMatchObject({ x: 280, y: 0, width: 90 });
});

test('AC 4 tabs have no press feedback', async () => {
  await render(bar(0));

  const tabs = screen.getAllByRole('tab');
  expect(tabs).toHaveLength(4);
  for (const item of tabs) expect(item.props.accessibilityHint).toBeUndefined();
});
