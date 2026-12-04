import { render, screen } from '@testing-library/react-native';
import { NavigationBar } from 'expo-navigation-bar';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { getActiveScenario, scenarios, setActiveScenario } from '../scenario';
import { VisualScenario } from '../visual-scenario';

jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return { Redirect: ({ href }: { href: string }) => <Text>{`redirect ${href}`}</Text> };
});
jest.mock('expo-navigation-bar', () => ({ NavigationBar: { setHidden: jest.fn() } }));

const frame = { x: 0, y: 0, width: 390, height: 844 };
const withInsets = (top: number) => ({ frame, insets: { top, right: 0, bottom: 0, left: 0 } });

beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));
afterEach(() => {
  setActiveScenario(null);
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

test('AC 5 an unknown state redirects home and sets nothing', async () => {
  await render(
    <SafeAreaProvider initialMetrics={withInsets(0)}>
      <VisualScenario state="nope" />
    </SafeAreaProvider>,
  );

  expect(screen.getByText('redirect /')).toBeOnTheScreen();
  expect(getActiveScenario()).toBeNull();
  expect(NavigationBar.setHidden).not.toHaveBeenCalled();
});

test('D-3 smoke with zero insets shows visual-ready and hides the navigation bar', async () => {
  await render(
    <SafeAreaProvider initialMetrics={withInsets(0)}>
      <VisualScenario state="smoke" />
    </SafeAreaProvider>,
  );

  expect(screen.getByTestId('visual-ready')).toBeOnTheScreen();
  expect(getActiveScenario()).toBe(scenarios.smoke);
  expect(NavigationBar.setHidden).toHaveBeenCalledWith(true);
});

test('D-3 smoke with a top inset never shows visual-ready', async () => {
  await render(
    <SafeAreaProvider initialMetrics={withInsets(24)}>
      <VisualScenario state="smoke" />
    </SafeAreaProvider>,
  );

  expect(screen.queryByTestId('visual-ready')).toBeNull();
  expect(screen.getByTestId('visual-insets')).toBeOnTheScreen();
});

test('AC 5 in a release bundle smoke redirects home and sets nothing', async () => {
  const g = globalThis as unknown as { __DEV__: boolean };
  const dev = g.__DEV__;
  g.__DEV__ = false;
  try {
    await render(
      <SafeAreaProvider initialMetrics={withInsets(0)}>
        <VisualScenario state="smoke" />
      </SafeAreaProvider>,
    );
  } finally {
    g.__DEV__ = dev;
  }

  expect(screen.getByText('redirect /')).toBeOnTheScreen();
  expect(getActiveScenario()).toBeNull();
});
