import { render, screen } from '@testing-library/react-native';

import LabsRoute from '@/app/(tabs)/labs';

jest.mock('../labs-screen', () => {
  const { Text } = jest.requireActual('react-native');
  return { LabsScreen: () => <Text>labs-screen-probe</Text> };
});

test('AC 13 the Labs route renders LabsScreen', async () => {
  await render(<LabsRoute />);
  expect(screen.getByText('labs-screen-probe')).toBeOnTheScreen();
});
