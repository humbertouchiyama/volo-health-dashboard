import { render, screen } from '@testing-library/react-native';

import AgeRoute from '@/app/age';

jest.mock('../bio-age-screen', () => {
  const { Text } = jest.requireActual('react-native');
  return { BioAgeScreen: () => <Text>bio-age-screen-probe</Text> };
});

test('AC 9 the VOLO Age route renders BioAgeScreen', async () => {
  await render(<AgeRoute />);
  expect(screen.getByText('bio-age-screen-probe')).toBeOnTheScreen();
});
