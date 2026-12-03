import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

test('renders a React Native component', async () => {
  await render(<Text>health</Text>);

  expect(screen.getByText('health')).toBeOnTheScreen();
});
