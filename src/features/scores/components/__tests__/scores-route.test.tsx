import { render, screen } from '@testing-library/react-native';

import ScoresRoute from '@/app/(tabs)/scores';

jest.mock('../scores-screen', () => {
  const { Text } = jest.requireActual('react-native');
  return { ScoresScreen: () => <Text>scores-screen-probe</Text> };
});

test('AC 10 the Scores route renders ScoresScreen', async () => {
  await render(<ScoresRoute />);
  expect(screen.getByText('scores-screen-probe')).toBeOnTheScreen();
});
