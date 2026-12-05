import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { useMotionReduced } from '../reduced-motion';

// The real store, not jest/motion-setup.js's mock (babel-jest hoists this above the imports).
jest.unmock('../reduced-motion');

let remove: jest.Mock;
let add: jest.SpyInstance;

const emit = (v: boolean) => (add.mock.calls.at(-1)![1] as (v: boolean) => void)(v);
const flush = () => act(async () => {});

beforeEach(() => {
  remove = jest.fn();
  add = jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove } as never);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useMotionReduced', () => {
  it('reads the system setting', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const { result } = await renderHook(() => useMotionReduced());
    await flush();
    expect(result.current).toBe(true);
  });

  it('follows a live change', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const { result } = await renderHook(() => useMotionReduced());
    await flush();
    expect(result.current).toBe(false);
    await act(async () => emit(true));
    expect(result.current).toBe(true);
    await act(async () => emit(false));
    expect(result.current).toBe(false);
    expect(add).toHaveBeenCalledWith('reduceMotionChanged', expect.any(Function));
  });

  it('event beats a slower query', async () => {
    let resolve: (v: boolean) => void = () => {};
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockReturnValue(new Promise<boolean>((r) => (resolve = r)));
    const { result } = await renderHook(() => useMotionReduced());
    await act(async () => emit(true));
    await act(async () => resolve(false));
    expect(result.current).toBe(true);
  });

  it('removes the listener after the last unmount', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const first = await renderHook(() => useMotionReduced());
    const second = await renderHook(() => useMotionReduced());
    await flush();
    await first.unmount();
    expect(remove).not.toHaveBeenCalled();
    await second.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
