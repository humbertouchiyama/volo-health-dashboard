import { render, renderHook, screen, within } from '@testing-library/react-native';

import RootLayout from '@/app/_layout';

import { createLabsRepository } from '../create-labs-repository';
import { useLabsRepository } from '../labs-context';

// _layout builds its repository at import time, so the stub lives inside the factory.
jest.mock('../create-labs-repository', () => {
  const stub = { getReport: jest.fn() };
  return { createLabsRepository: () => stub };
});
// LaunchGate has its own tests; its query would outlive this layout probe.
jest.mock('@/features/connect/hooks/use-connect', () => ({ LaunchGate: () => null }));
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: jest.fn(() => [true, null]) }));
jest.mock('expo-splash-screen', () => ({
  ...jest.requireActual('expo-splash-screen'),
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));
// Marks the real root export, so a plain View with the same testID does not pass.
jest.mock('react-native-gesture-handler', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    ...jest.requireActual('react-native-gesture-handler'),
    GestureHandlerRootView: (props: object) => createElement(View, { ...props, accessibilityHint: 'gesture-handler-root' }),
  };
});
jest.mock('expo-router', () => {
  const Probe = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const context = require('../labs-context') as typeof import('../labs-context');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const factory = require('../create-labs-repository') as typeof import('../create-labs-repository');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text } = require('react-native') as typeof import('react-native');
    return <Text>{context.useLabsRepository() === factory.createLabsRepository() ? 'ok' : 'no'}</Text>;
  };
  Probe.displayName = 'StackProbe';
  const Screen = () => null;
  Screen.displayName = 'StackProbeScreen';
  Probe.Screen = Screen;
  return { ...jest.requireActual('expo-router'), Stack: Probe };
});

test('AC 10 the root layout provides the labs repository', async () => {
  expect(createLabsRepository()).toBeDefined();
  await render(<RootLayout />);
  expect(screen.getByText('ok')).toBeOnTheScreen();
});

test('u2 AC 5 the root layout renders its tree inside the gesture root', async () => {
  await render(<RootLayout />);
  const root = screen.getByTestId('gesture-root');
  expect(root.props.accessibilityHint).toBe('gesture-handler-root');
  expect(within(root).getByText('ok')).toBeOnTheScreen();
});

test('AC 10 useLabsRepository outside a provider throws', async () => {
  await expect(async () => await renderHook(() => useLabsRepository())).rejects.toThrow(
    new Error('useLabsRepository needs a LabsRepositoryProvider'),
  );
});
