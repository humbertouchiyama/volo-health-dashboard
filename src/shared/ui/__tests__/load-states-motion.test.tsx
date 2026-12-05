import { fireEvent, render, screen } from '@testing-library/react-native';

import { haptics } from '@/shared/motion/haptics';

import { MessageBlock } from '../load-states';
import { SavedBanner } from '../saved-banner';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/shared/motion/haptics');
jest.mock('@/shared/motion/press-feedback', () => {
  const { createElement } = jest.requireActual('react');
  const { PressFeedback } = jest.requireActual('@/shared/motion/press-feedback');
  return { PressFeedback: (props: object) => createElement(PressFeedback, { ...props, nativeID: 'press-feedback' }) };
});

beforeEach(() => jest.clearAllMocks());

async function pressOnce(name: string, handler: jest.Mock) {
  const node = screen.getByRole('button', { name });
  expect(node.props.nativeID).toBe('press-feedback');

  await fireEvent.press(node);

  expect(handler).toHaveBeenCalledTimes(1);
  expect(haptics.marker).not.toHaveBeenCalled();
  expect(haptics.tab).not.toHaveBeenCalled();
}

test('AC 2 AC 8 the MessageBlock button is PressFeedback and silent', async () => {
  const onPress = jest.fn();
  await render(<MessageBlock text="Could not load" action="Try again" onPress={onPress} />);

  await pressOnce('Try again', onPress);
});

test('AC 2 AC 8 the SavedBanner Retry is PressFeedback and silent', async () => {
  const onRetry = jest.fn();
  await render(<SavedBanner text="Offline" onRetry={onRetry} />);

  await pressOnce('Retry', onRetry);
});
