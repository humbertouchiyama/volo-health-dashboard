import { useEffect, useRef, useState } from 'react';
import { Text, type TextProps } from 'react-native';

import { useMotionReduced } from './reduced-motion';

const DURATION_MS = 700;

const defaultFormat = (n: number) => String(Math.round(n));

// Counts once per mount toward the mount value; anything else shows at once (u1 spec Design 3).
export function CountUp({
  value,
  format = defaultFormat,
  ...rest
}: { value: number; format?: (n: number) => string } & TextProps) {
  const reduced = useMotionReduced();
  const [target] = useState(value);
  const [ended, setEnded] = useState(false);
  const [shown, setShown] = useState(0);
  const start = useRef<number | null>(null);
  // Decided during render, so an old number is never committed after the count has ended.
  const over = ended || reduced || value !== target;
  if (over && !ended) setEnded(true);

  useEffect(() => {
    if (over) return;
    // A StrictMode re-run continues the count instead of restarting it.
    start.current ??= performance.now();
    const begin = start.current;
    let frame = 0;
    const tick = () => {
      const f = Math.min(1, (performance.now() - begin) / DURATION_MS);
      setShown(target * (1 - (1 - f) ** 3));
      if (f < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [over, target]);

  return (
    <Text accessibilityLabel={format(value)} {...rest}>
      {format(over ? value : shown)}
    </Text>
  );
}
