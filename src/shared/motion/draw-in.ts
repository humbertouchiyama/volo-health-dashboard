import { useEffect } from 'react';
import {
  cancelAnimation,
  Easing,
  ReduceMotion,
  type SharedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useMotionReduced } from './reduced-motion';

const DRAW = { duration: 700, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never };

// 0 to 1 once per mount; reduced motion is drawn at once, also mid-way (u1 spec "The change").
export function useDrawIn(): SharedValue<number> {
  const reduced = useMotionReduced();
  const progress = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(progress);
      progress.set(1);
    } else if (progress.get() === 0) {
      progress.set(withTiming(1, DRAW));
    }
  }, [reduced, progress]);

  return progress;
}
