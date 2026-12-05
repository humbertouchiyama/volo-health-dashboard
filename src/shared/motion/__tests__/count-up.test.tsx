import { act, render, screen } from '@testing-library/react-native';

import { CountUp } from '../count-up';

const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const text = () => screen.getByTestId('n').props.children as string;

// Reanimated and React keep timers of their own, so count only CountUp's frame callbacks.
let raf: jest.SpyInstance<number, [FrameRequestCallback]>;
let caf: jest.SpyInstance<void, [handle: number | null | undefined]>;
const ticks = () => raf.mock.calls.filter(([cb]) => cb.name === 'tick').length;
const lastTickId = () => {
  const i = raf.mock.calls.findLastIndex(([cb]) => cb.name === 'tick');
  return raf.mock.results[i].value as number;
};

beforeEach(() => {
  jest.useFakeTimers();
  raf = jest.spyOn(globalThis, 'requestAnimationFrame');
  caf = jest.spyOn(globalThis, 'cancelAnimationFrame');
});

afterEach(() => {
  raf.mockRestore();
  caf.mockRestore();
  jest.useRealTimers();
});

describe('CountUp', () => {
  it('counts once', async () => {
    setMotionReduced(false);
    await render(<CountUp testID="n" value={82} />);
    expect(text()).toBe('0');
    expect(screen.getByLabelText('82')).toBeTruthy();
    await advance(300);
    expect(Number(text())).toBeGreaterThan(0);
    expect(Number(text())).toBeLessThan(82);
    await advance(500);
    expect(text()).toBe('82');
  });

  it('custom format', async () => {
    setMotionReduced(false);
    await render(<CountUp testID="n" value={41.3} format={(n) => n.toFixed(1)} />);
    expect(text()).toBe('0.0');
    expect(screen.getByLabelText('41.3')).toBeTruthy();
    await advance(800);
    expect(text()).toBe('41.3');
    expect(screen.getByLabelText('41.3')).toBeTruthy();
  });

  it('caller label wins', async () => {
    await render(<CountUp testID="n" value={82} accessibilityLabel="Score 82" />);
    expect(screen.getByTestId('n').props.accessibilityLabel).toBe('Score 82');
  });

  it('reduced is final', async () => {
    await render(<CountUp testID="n" value={82} />);
    expect(text()).toBe('82');
  });

  it('new value shows at once', async () => {
    setMotionReduced(false);
    const view = await render(<CountUp testID="n" value={82} />);
    await advance(800);
    expect(text()).toBe('82');
    await view.rerender(<CountUp testID="n" value={64} />);
    expect(text()).toBe('64');
  });

  it('a changed value never renders the previous number', async () => {
    const format = jest.fn((n: number) => String(n));
    const view = await render(<CountUp testID="n" value={82} format={format} />);
    for (const [next, previous] of [[64, 82], [82, 64]]) {
      format.mockClear();
      await view.rerender(<CountUp testID="n" value={next} format={format} />);
      expect(format).not.toHaveBeenCalledWith(previous);
      expect(text()).toBe(String(next));
    }
  });

  it('a return to the mount value never restarts the count', async () => {
    setMotionReduced(false);
    const view = await render(<CountUp testID="n" value={82} />);
    await advance(200);
    await view.rerender(<CountUp testID="n" value={64} />);
    const after = ticks();
    await view.rerender(<CountUp testID="n" value={82} />);
    expect(text()).toBe('82');
    await advance(800);
    expect(text()).toBe('82');
    expect(ticks()).toBe(after);
  });

  it('new value mid-count shows at once', async () => {
    setMotionReduced(false);
    const view = await render(<CountUp testID="n" value={82} />);
    await advance(200);
    await view.rerender(<CountUp testID="n" value={64} />);
    expect(text()).toBe('64');
    expect(screen.getByLabelText('64')).toBeTruthy();
    const after = ticks();
    await advance(800);
    expect(text()).toBe('64');
    expect(ticks()).toBe(after);
  });

  it('reduced mid-count', async () => {
    setMotionReduced(false);
    const view = await render(<CountUp testID="n" value={82} />);
    await advance(200);
    expect(text()).not.toBe('82');
    setMotionReduced(true);
    await view.rerender(<CountUp testID="n" value={82} />);
    expect(text()).toBe('82');
  });

  it('zero', async () => {
    setMotionReduced(false);
    await render(<CountUp testID="n" value={0} />);
    expect(text()).toBe('0');
    await advance(800);
    expect(text()).toBe('0');
    const after = ticks();
    await advance(800);
    expect(ticks()).toBe(after);
  });

  it('unmount cancels', async () => {
    setMotionReduced(false);
    const view = await render(<CountUp testID="n" value={82} />);
    await advance(200);
    expect(ticks()).toBeGreaterThan(0);
    const pending = lastTickId();
    await view.unmount();
    expect(caf).toHaveBeenCalledWith(pending);
    const after = ticks();
    await advance(800);
    expect(ticks()).toBe(after);
  });
});
