import { render, screen } from '@testing-library/react-native';

import TodayRoute from '@/app/(tabs)/index';

jest.mock('../today-screen', () => {
  const { Text } = jest.requireActual('react-native');
  return { TodayScreen: () => <Text>today-screen-probe</Text> };
});

test('AC 15 the Today route renders TodayScreen', async () => {
  await render(<TodayRoute />);
  expect(screen.getByText('today-screen-probe')).toBeOnTheScreen();
});
