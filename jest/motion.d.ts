// Globals and matchers installed by jest/motion-setup.js (u1 spec Design 6).
declare global {
  function setMotionReduced(reduced: boolean): void;

  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace jest {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface Matchers<R, T = {}> {
      toHaveAnimatedStyle(
        style: Record<string, unknown> | Record<string, unknown>[],
        config?: { shouldMatchAllProps?: boolean },
      ): R;
    }
  }
}

export {};
