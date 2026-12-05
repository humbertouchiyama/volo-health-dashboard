import { render, renderHook, screen } from '@testing-library/react-native';
import { View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import * as Worklets from 'react-native-worklets';

import { useMotionReduced } from '../reduced-motion';

// No local mocks: proves the shared Jest setup alone (u1 spec AC 9).
function G() {
  const pan = usePanGesture({});
  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={pan}>
        <View testID="target" />
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

describe('jest motion setup', () => {
  it('loads gestures and worklets', async () => {
    expect(typeof Worklets.scheduleOnRN).toBe('function');
    await render(<G />);
    expect(screen.getByTestId('target')).toBeTruthy();

    const { result, rerender } = await renderHook(() => useMotionReduced());
    expect(result.current).toBe(true);
    setMotionReduced(false);
    await rerender({});
    expect(result.current).toBe(false);
  });

  it('resets reduced motion', async () => {
    const { result } = await renderHook(() => useMotionReduced());
    expect(result.current).toBe(true);
  });
});
