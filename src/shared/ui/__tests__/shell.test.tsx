import { fireEvent, renderHook } from '@testing-library/react-native';
import { useFonts } from 'expo-font';
import { renderRouter, screen } from 'expo-router/testing-library';
import * as SplashScreen from 'expo-splash-screen';
import { StyleSheet } from 'react-native';

import Activity from '@/app/(tabs)/activity';
import Labs from '@/app/(tabs)/labs';
import Scores from '@/app/(tabs)/scores';
import TabsLayout from '@/app/(tabs)/_layout';
import RootLayout from '@/app/_layout';
import { Fonts, useColors } from '@/constants/theme';
import { TabPlaceholder } from '@/shared/ui/tab-placeholder';

// Access is granted, so the shell draws its tabs and never opens Connect.
jest.mock('@/shared/health/create-health-repository', () => ({
  createHealthRepository: () => new (jest.requireActual('@/shared/health/fake-source').FakeSource)(),
}));
// No gc timers in the root client, so jest exits.
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  class QueryClient extends actual.QueryClient {
    constructor() {
      super({ defaultOptions: { queries: { gcTime: Infinity } } });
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

// Today lives in a feature, which shared code never imports.
const Today = () => <TabPlaceholder title="Today" />;
const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Today,
  '(tabs)/scores': Scores,
  '(tabs)/activity': Activity,
  '(tabs)/labs': Labs,
};
const TITLES = ['Today', 'Scores', 'Activity', 'Labs'];

beforeEach(() => {
  jest.mocked(useFonts).mockReturnValue([true, null]);
  jest.mocked(SplashScreen.hideAsync).mockClear();
});

afterEach(() => jest.restoreAllMocks());

const selected = () =>
  screen
    .getAllByRole('tab')
    .filter((tab) => tab.props.accessibilityState.selected)
    .map((tab) => tab.props.accessibilityLabel);

test('AC 1 the bar has four tabs in order and only Today is selected', async () => {
  await renderRouter(routes, { initialUrl: '/' });

  expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual(TITLES);
  expect(selected()).toEqual(['Today']);
});

test('AC 2 pressing a tab changes the path, the selection and the header', async () => {
  const app = await renderRouter(routes, { initialUrl: '/' });

  for (const [title, path] of [
    ['Scores', '/scores'],
    ['Activity', '/activity'],
    ['Labs', '/labs'],
    ['Today', '/'],
  ]) {
    await fireEvent.press(screen.getByRole('tab', { name: title }));

    expect(app.getPathname()).toBe(path);
    expect(screen.getByRole('tab', { name: title })).toBeSelected();
    expect(selected()).toEqual([title]);
    expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
  }
});

test('AC 3 pending fonts keep the splash screen up and render no tab', async () => {
  jest.mocked(useFonts).mockReturnValue([false, null]);

  await renderRouter(routes, { initialUrl: '/' });

  expect(screen.queryAllByRole('tab')).toHaveLength(0);
  expect(SplashScreen.preventAutoHideAsync).toHaveBeenCalled();
  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
});

test.each([
  ['loaded fonts', [true, null]],
  ['a font error', [false, new Error('font')]],
] as [string, [boolean, Error | null]][])('AC 3 %s render the tabs and hide the splash screen', async (_name, result) => {
  jest.mocked(useFonts).mockReturnValue(result);

  await renderRouter(routes, { initialUrl: '/' });

  expect(screen.getAllByRole('tab')).toHaveLength(4);
  expect(SplashScreen.hideAsync).toHaveBeenCalled();
});

test('AC 4 labels use the app font and colours, and the palette stays dark', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  jest.spyOn(require('react-native'), 'useColorScheme').mockReturnValue('light');
  await renderRouter(routes, { initialUrl: '/' });
  const label = (title: string) => {
    const tab = screen.getByRole('tab', { name: title });
    const [text] = tab.queryAll((node) => node.type === 'Text');
    return StyleSheet.flatten(text.props.style);
  };

  expect(label('Today')).toMatchObject({ fontFamily: Fonts.regular, color: '#EDEDEF' });
  expect(label('Scores')).toMatchObject({ fontFamily: Fonts.regular, color: '#8B8D94' });
  const { result } = await renderHook(useColors);
  expect(result.current.surface).toBe('#0A0A0C');
});
