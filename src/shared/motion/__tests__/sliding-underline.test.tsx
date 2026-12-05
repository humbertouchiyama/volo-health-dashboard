import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, View } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { useColors } from '@/constants/theme';

import { SlidingUnderline } from '../sliding-underline';

type Placed = { left: number; top: number; width: number };
const animatedOf = (node: unknown) => (getAnimatedStyle as unknown as (n: unknown) => Placed)(node);

const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
// A plain .set() lands on the next frame in Reanimated's JS mode; a 220 ms slide is far from done.
const ONE_FRAME = 16;

type Props = { x: number; y: number; width: number; color?: string };
const tree = (props: Props) => (
  <View testID="host">
    <SlidingUnderline {...props} />
  </View>
);
const line = () => screen.getByTestId('host').children[0] as unknown as { props: Record<string, unknown> };

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

async function placed() {
  const view = await render(tree({ x: 0, y: 0, width: 0 }));
  await view.rerender(tree({ x: 10, y: 40, width: 50 }));
  await advance(ONE_FRAME);
  return view;
}

describe('SlidingUnderline', () => {
  it('first placement is in place', async () => {
    setMotionReduced(false);
    await placed();
    expect(line()).toHaveAnimatedStyle({ left: 10, top: 40, width: 50 });
  });

  it('later change slides', async () => {
    setMotionReduced(false);
    const view = await placed();
    await view.rerender(tree({ x: 110, y: 40, width: 70 }));
    await advance(110);
    const mid = animatedOf(line());
    expect(mid.left).toBeGreaterThan(10);
    expect(mid.left).toBeLessThan(110);
    expect(mid.width).toBeGreaterThan(50);
    expect(mid.width).toBeLessThan(70);
    await advance(300);
    expect(line()).toHaveAnimatedStyle({ left: 110, width: 70 });
  });

  it('reduced jumps', async () => {
    const view = await placed();
    await view.rerender(tree({ x: 110, y: 40, width: 70 }));
    await advance(ONE_FRAME);
    expect(line()).toHaveAnimatedStyle({ left: 110, top: 40, width: 70 });
  });

  it('shape and access', async () => {
    let accent = '';
    function Probe() {
      accent = useColors().accent;
      return <Text>probe</Text>;
    }
    const view = await render(
      <View testID="host">
        <SlidingUnderline x={0} y={0} width={10} />
        <Probe />
      </View>,
    );
    const props = line().props;
    expect(StyleSheet.flatten(props.style as never)).toMatchObject({
      position: 'absolute',
      height: 2,
      backgroundColor: accent,
    });
    expect(accent).not.toBe('');
    expect(props.pointerEvents).toBe('none');
    expect(props.accessibilityElementsHidden).toBe(true);
    expect(props.importantForAccessibility).toBe('no-hide-descendants');

    await view.rerender(tree({ x: 0, y: 0, width: 10, color: '#123456' }));
    expect(StyleSheet.flatten(line().props.style as never)).toMatchObject({ backgroundColor: '#123456' });
  });
});
