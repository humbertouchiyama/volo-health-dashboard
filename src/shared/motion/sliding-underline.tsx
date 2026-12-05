import { useEffect, useRef } from 'react';
import type { ColorValue } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useColors } from '@/constants/theme';

import { useMotionReduced } from './reduced-motion';

const SLIDE = { duration: 220, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never };

// First placement and reduced motion jump; later changes slide (u1 spec "The change").
export function SlidingUnderline({
  x,
  y,
  width,
  color,
}: {
  x: number;
  y: number;
  width: number;
  color?: ColorValue;
}) {
  const colors = useColors();
  const reduced = useMotionReduced();
  const left = useSharedValue(x);
  const top = useSharedValue(y);
  const w = useSharedValue(width);
  const previousWidth = useRef(width);

  useEffect(() => {
    // A parent's first onLayout reports x before a real width: never slide in from 0 (u1 plan Review 2).
    const jump = reduced || previousWidth.current === 0;
    previousWidth.current = width;
    if (jump) {
      left.set(x);
      top.set(y);
      w.set(width);
    } else {
      left.set(withTiming(x, SLIDE));
      top.set(withTiming(y, SLIDE));
      w.set(withTiming(width, SLIDE));
    }
  }, [x, y, width, reduced, left, top, w]);

  const animated = useAnimatedStyle(() => ({ left: left.get(), top: top.get(), width: w.get() }));

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ position: 'absolute', height: 2, backgroundColor: color ?? colors.accent }, animated]}
    />
  );
}
