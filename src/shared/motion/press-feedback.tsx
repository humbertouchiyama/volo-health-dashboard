import { useState } from 'react';
import {
  type GestureResponderEvent,
  Pressable,
  type PressableProps,
  type PressableStateCallbackType,
  StyleSheet,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useMotionReduced } from './reduced-motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const IN_MS = 90;
const OUT_MS = 160;
const PRESSED_FACTOR = 0.9;
const PRESSED_SCALE = 0.98;
const REDUCED_FACTOR = 0.7;

const timing = (duration: number) => ({
  duration,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.Never,
});

type Transform = Record<string, unknown>[];

// One host node; the animated style composes with the caller's (u1 spec Design 2, style rule).
export function PressFeedback(props: PressableProps) {
  const { style, disabled, onPressIn, onPressOut, ...rest } = props;
  const reduced = useMotionReduced();
  const [pressed, setPressed] = useState(false);
  const f = useSharedValue(1);
  const s = useSharedValue(1);

  const caller = typeof style === 'function' ? style({ pressed } as PressableStateCallbackType) : style;
  const flat = StyleSheet.flatten(caller) ?? {};
  const restOpacity = typeof flat.opacity === 'number' ? flat.opacity : 1;
  const moves: Transform = Array.isArray(flat.transform) ? (flat.transform as Transform) : [];

  const animated = useAnimatedStyle(() => ({
    opacity: restOpacity * f.get(),
    transform: [...moves, { scale: s.get() }],
  }));

  const handlePressIn = (event: GestureResponderEvent) => {
    if (disabled !== true) {
      // Reduced: a still dim, no timing (u1 spec AC 2).
      if (reduced) {
        f.set(REDUCED_FACTOR);
      } else {
        f.set(withTiming(PRESSED_FACTOR, timing(IN_MS)));
        s.set(withTiming(PRESSED_SCALE, timing(IN_MS)));
      }
    }
    setPressed(true);
    onPressIn?.(event);
  };

  const handlePressOut = (event: GestureResponderEvent) => {
    if (reduced) {
      f.set(1);
      s.set(1);
    } else {
      f.set(withTiming(1, timing(OUT_MS)));
      s.set(withTiming(1, timing(OUT_MS)));
    }
    setPressed(false);
    onPressOut?.(event);
  };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[caller, animated]}
    />
  );
}
