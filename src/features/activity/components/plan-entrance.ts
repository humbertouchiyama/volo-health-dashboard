import { useEffect, useState } from 'react';
import { cancelAnimation, type EasingFunction, type EasingFunctionFactory, ReduceMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { useMotionReduced } from '@/shared/motion/reduced-motion';

export type PlanMemory = Map<string, boolean>;
type Timing = { delay: number; duration: number; easing: EasingFunction | EasingFunctionFactory };

// 0 to 1 when a value first shows as on; the memory outlives plan remounts (plan-success-motion spec AC 6).
export function useEntrance(memory: PlanMemory, key: string, on: boolean, { delay, duration, easing }: Timing) {
  const reduced = useMotionReduced();
  const [enter] = useState(() => on && memory.get(key) !== true);
  const progress = useSharedValue(enter && !reduced ? 0 : 1);

  useEffect(() => {
    memory.set(key, on);
  }, [memory, key, on]);

  useEffect(() => {
    if (reduced || !enter) {
      cancelAnimation(progress);
      progress.set(1);
    } else if (progress.get() === 0) {
      const timing = withTiming(1, { duration, easing, reduceMotion: ReduceMotion.Never });
      progress.set(withDelay(delay, timing, ReduceMotion.Never));
    }
  }, [reduced, enter, progress, delay, duration, easing]);

  return progress;
}
