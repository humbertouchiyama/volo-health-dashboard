import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { haptics } from '@/shared/motion/haptics';

import { BlockedView } from '../blocked-view';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/'),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn() }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { PressFeedback } = jest.requireActual('@/shared/motion/press-feedback');
  return { PressFeedback: (props: object) => createElement(PressFeedback, { ...props, nativeID: 'press-feedback' }) };
});

const SOURCE = 'APPLE HEALTH · NO DATA SEEN';
const onPrimary = jest.fn();
const onSecondary = jest.fn();
const onSource = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

type Over = { onSecondary?: () => void; secondaryDisabled?: boolean };
const show = (over: Over = { onSecondary }) =>
  render(<BlockedView kind="noData" os="ios" lastData={null} onPrimary={onPrimary} onSource={onSource} {...over} />);
const source = () => screen.getByRole('link', { name: SOURCE });
const primary = () => screen.getByRole('button', { name: 'Open Settings' });
const secondary = () => screen.getByRole('button', { name: 'Check again' });
const noHaptic = () => {
  expect(haptics.marker).not.toHaveBeenCalled();
  expect(haptics.tab).not.toHaveBeenCalled();
};
const frame = () => act(async () => jest.advanceTimersByTime(16));

test('AC 3 AC 8 the three targets are PressFeedback and silent', async () => {
  await show();

  for (const node of [source(), primary(), secondary()]) {
    expect(node.props.nativeID).toBe('press-feedback');
    await fireEvent.press(node);
  }

  expect(onSource).toHaveBeenCalledTimes(1);
  expect(onPrimary).toHaveBeenCalledTimes(1);
  expect(onSecondary).toHaveBeenCalledTimes(1);
  noHaptic();
});

test('AC 3 AC 8 a secondary with no action is PressFeedback and silent', async () => {
  await show({});

  expect(secondary().props.nativeID).toBe('press-feedback');
  await fireEvent.press(secondary());

  noHaptic();
});

test('AC 3 a disabled secondary keeps its resting dim and does nothing', async () => {
  await show({ onSecondary, secondaryDisabled: true });
  const rest = { opacity: 0.8 };

  expect(secondary().props.nativeID).toBe('press-feedback');
  expect(secondary()).toHaveAnimatedStyle(rest);
  await fireEvent(secondary(), 'pressIn');
  await frame();
  expect(secondary()).toHaveAnimatedStyle(rest);
  await fireEvent(secondary(), 'pressOut');
  await frame();
  expect(secondary()).toHaveAnimatedStyle(rest);
  await fireEvent.press(secondary());

  expect(onSecondary).not.toHaveBeenCalled();
  noHaptic();
});
