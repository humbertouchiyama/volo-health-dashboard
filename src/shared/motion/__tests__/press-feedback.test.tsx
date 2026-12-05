import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { type PressableProps, StyleSheet, Text } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { PressFeedback } from '../press-feedback';

type Animated = { opacity: number; transform: Record<string, number>[] };
const animatedOf = (node: unknown) =>
  (getAnimatedStyle as unknown as (n: unknown) => Animated)(node);

const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
// A plain .set() lands on the next frame in Reanimated's JS mode; a 90 ms timing is still near 1.
const ONE_FRAME = 16;

async function renderButton(props: Partial<PressableProps> = {}) {
  await render(
    <PressFeedback accessibilityRole="button" accessibilityLabel="Share" {...props}>
      <Text>Share</Text>
    </PressFeedback>,
  );
  return screen.getByRole('button', { name: 'Share' });
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PressFeedback', () => {
  it('moves on press', async () => {
    setMotionReduced(false);
    const node = await renderButton();
    await fireEvent(node, 'pressIn');
    await advance(200);
    expect(node).toHaveAnimatedStyle({ opacity: 0.9, transform: [{ scale: 0.98 }] });
    await fireEvent(node, 'pressOut');
    await advance(200);
    expect(node).toHaveAnimatedStyle({ opacity: 1, transform: [{ scale: 1 }] });
  });

  it('is between rest and pressed mid-way', async () => {
    setMotionReduced(false);
    const node = await renderButton();
    await fireEvent(node, 'pressIn');
    await advance(30);
    const mid = animatedOf(node);
    expect(mid.opacity).toBeGreaterThan(0.9);
    expect(mid.opacity).toBeLessThan(1);
  });

  it('reduced is a still dim', async () => {
    const node = await renderButton();
    await fireEvent(node, 'pressIn');
    await advance(ONE_FRAME);
    expect(node).toHaveAnimatedStyle({ opacity: 0.7, transform: [{ scale: 1 }] });
    await fireEvent(node, 'pressOut');
    await advance(ONE_FRAME);
    expect(node).toHaveAnimatedStyle({ opacity: 1, transform: [{ scale: 1 }] });
  });

  it('disabled gives nothing', async () => {
    setMotionReduced(false);
    const onPress = jest.fn();
    const node = await renderButton({ disabled: true, onPress });
    await fireEvent(node, 'pressIn');
    await advance(200);
    expect(node).toHaveAnimatedStyle({ opacity: 1, transform: [{ scale: 1 }] });
    await fireEvent.press(node);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('keeps the caller contract', async () => {
    const onPress = jest.fn();
    const inFn = jest.fn();
    const outFn = jest.fn();
    const styleFn = jest.fn(({ pressed }: { pressed: boolean }) => ({
      flex: 1,
      borderWidth: pressed ? 2 : 1,
    }));
    const node = await renderButton({
      testID: 'pf',
      nativeID: 'n',
      accessibilityState: { disabled: false },
      onPress,
      onPressIn: inFn,
      onPressOut: outFn,
      style: styleFn,
    });
    expect(node.props.testID).toBe('pf');
    expect(node.props.nativeID).toBe('n');
    expect(node.props.accessibilityState).toEqual({ disabled: false });

    await fireEvent(node, 'pressIn');
    expect(styleFn).toHaveBeenLastCalledWith({ pressed: true });
    expect(StyleSheet.flatten(node.props.style)).toMatchObject({ borderWidth: 2 });
    await fireEvent.press(node);
    await fireEvent(node, 'pressOut');
    expect(StyleSheet.flatten(node.props.style)).toMatchObject({ borderWidth: 1 });

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(inFn).toHaveBeenCalledTimes(1);
    expect(outFn).toHaveBeenCalledTimes(1);
  });

  it('pressOut without pressIn', async () => {
    const node = await renderButton();
    await expect(fireEvent(node, 'pressOut')).resolves.not.toThrow();
    expect(node).toHaveAnimatedStyle({ opacity: 1 });
  });

  it("disabled keeps the caller's dim and transform", async () => {
    setMotionReduced(false);
    const node = await renderButton({
      disabled: true,
      style: { opacity: 0.8, transform: [{ translateY: 4 }] },
    });
    const still = { opacity: 0.8, transform: [{ translateY: 4 }, { scale: 1 }] };
    expect(node).toHaveAnimatedStyle(still);
    await fireEvent(node, 'pressIn');
    await advance(200);
    expect(node).toHaveAnimatedStyle(still);
  });

  it('composes with the caller while pressed', async () => {
    setMotionReduced(false);
    const node = await renderButton({
      style: ({ pressed }) => ({ opacity: 0.6, transform: [{ translateY: pressed ? 2 : 4 }] }),
    });
    await fireEvent(node, 'pressIn');
    await advance(200);
    const pressed = animatedOf(node);
    expect(pressed.opacity).toBeCloseTo(0.54);
    expect(pressed.transform).toEqual([{ translateY: 2 }, { scale: 0.98 }]);
    await fireEvent(node, 'pressOut');
    await advance(300);
    expect(node).toHaveAnimatedStyle({ opacity: 0.6, transform: [{ translateY: 4 }, { scale: 1 }] });
  });

  it('reduced composes too', async () => {
    const node = await renderButton({ style: { opacity: 0.8 } });
    await fireEvent(node, 'pressIn');
    await advance(ONE_FRAME);
    expect(animatedOf(node).opacity).toBeCloseTo(0.56);
    expect(animatedOf(node).transform).toEqual([{ scale: 1 }]);
  });
});
