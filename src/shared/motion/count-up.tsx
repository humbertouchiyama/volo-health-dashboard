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
  const [shown, setShown] = useState(reduced ? value : 0);
  const target = useRef(value);
  const done = useRef(false);
  const start = useRef<number | null>(null);

  useEffect(() => {
    if (reduced || done.current || value !== target.current) {
      done.current = true;
      setShown(value);
      return;
    }
    // A StrictMode re-run continues the count instead of restarting it.
    start.current ??= performance.now();
    const begin = start.current;
    let frame = 0;
    const tick = () => {
      const f = Math.min(1, (performance.now() - begin) / DURATION_MS);
      setShown(target.current * (1 - (1 - f) ** 3));
      if (f === 1) {
        done.current = true;
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);

  return (
    <Text accessibilityLabel={format(value)} {...rest}>
      {format(shown)}
    </Text>
  );
}
