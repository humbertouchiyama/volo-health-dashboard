import { act, renderHook } from '@testing-library/react-native';

import { useDrawIn } from '../draw-in';

const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useDrawIn', () => {
  it('draws once', async () => {
    setMotionReduced(false);
    const { result, rerender } = await renderHook(() => useDrawIn());
    expect(result.current.get()).toBe(0);
    await advance(350);
    expect(result.current.get()).toBeGreaterThan(0);
    expect(result.current.get()).toBeLessThan(1);
    await advance(450);
    expect(result.current.get()).toBe(1);
    await rerender({});
    await advance(100);
    expect(result.current.get()).toBe(1);
  });

  it('reduced starts drawn', async () => {
    const { result } = await renderHook(() => useDrawIn());
    expect(result.current.get()).toBe(1);
  });

  it('reduced mid-way snaps', async () => {
    setMotionReduced(false);
    const { result, rerender } = await renderHook(() => useDrawIn());
    await advance(200);
    expect(result.current.get()).toBeLessThan(1);
    setMotionReduced(true);
    await rerender({});
    expect(result.current.get()).toBe(1);
  });
});
