# Shared motion and haptics primitives Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** Add `src/shared/motion/` (press feedback, sliding underline, count-up, draw-in, haptics,
live reduced motion) and a Jest setup in which any test can use Reanimated, so u2 to u6 only consume.

**Architecture:** Five seam files plus `reduced-motion.ts`, each owning its reduced-motion branch.
Reanimated 4 shared values for press, underline and draw-in; a JS frame loop for count-up;
`expo-haptics` behind a presence check. Jest wiring in `jest.config.js` + `jest/`.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19.3 (React Compiler on), Reanimated 4.7.1,
worklets 0.13.0, Gesture Handler 3.3.0, expo-haptics ~58.0.8, jest-expo + RNTL 14 (`await render`).

**Spec:** `docs/adw/specs/2026-12-05-volo-c1-f1/01-motion-primitives.md` (Design 1-6, AC 1-10). Every
number below comes from its "The change" table.

## Global Constraints

- Seam names and signatures exactly as the spec table; named exports; no barrel file.
- Shared values: `.get()` / `.set()` only, never `.value` (React Compiler).
- Every `withTiming`: `{ duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }`.
- Comment rule: one terse line + spec ref (`// u1 spec Design 5`). No `console.*`.
- `app.json` must stay byte-identical. Install only with `npx expo install expo-haptics`.
- Tests: no `.skip`, no time-zone dependence, fake timers + `act` for time, `await render`.
- In-repo tests see `useMotionReduced() === true` unless `setMotionReduced(false)` (Task 1).

## Review Focus

1. A reduced-motion user on cold start: the store value flips to `true` after a few ms; a count-up or
   draw-in already running must snap to final (Task 5 AC 5 test, Task 6 test `reduced mid-count`).
2. The parent's first `onLayout` often reports `x` before a real `width`; the underline must not slide
   in from 0 (Task 4 test `first placement is in place`).
3. One-decimal formats (VOLO Age 41.3) and a `value` of 0 (Task 6 tests `custom format`, `zero`).
4. A tab tap on a phone whose build lacks `ExpoHaptics`, or a lookup that throws under Jest
   (`requireOptionalNativeModule` in jest-expo scans stack frames): silent (Task 2 tests).
5. A pressable that is `disabled`, or released without a press-in: no feedback, no crash (Task 3).

---

### Task 1: Reduced-motion store, Jest wiring, `expo-haptics`

**Files:**
- Modify: `jest.config.js` (add three keys), `package.json`, `package-lock.json` (via expo install)
- Create: `src/shared/motion/reduced-motion.ts`, `jest/motion-setup.js`, `jest/motion.d.ts`
- Test: `src/shared/motion/__tests__/reduced-motion.test.tsx`, `src/shared/motion/__tests__/jest-setup.test.tsx`

**Interfaces:**
- Produces: `useMotionReduced(): boolean` from `@/shared/motion/reduced-motion`; global
  `setMotionReduced(reduced: boolean): void` in every test; `expect(el).toHaveAnimatedStyle(style)`.

The store exists before the setup mocks it (Steps 3-6 before Step 7): a `jest.mock` of a missing
path fails every suite.

- [ ] **Step 1: Record the baseline.** Run `CI=1 npx jest 2>&1 | tail -5`. Expected: `Test Suites: 54 passed, 54 total`, `Tests: 1107 passed` (if main moved, note the numbers; Task 7 checks +7 suites).
- [ ] **Step 2: Install.** Run `npx expo install expo-haptics`. Expected: `package.json` gains `"expo-haptics": "~58.0.8"` (or the patch expo picks); `git diff --stat app.json` prints nothing.
- [ ] **Step 3: Write the failing test** `reduced-motion.test.tsx`. First line `jest.unmock('../reduced-motion');` (a no-op until Step 7, required after). Helpers: `const remove = jest.fn(); const add = jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove } as never);` and `const emit = (v: boolean) => (add.mock.calls.at(-1)![1] as (v: boolean) => void)(v);`. Tests (`renderHook` from RNTL, `await act(async () => {})` to flush):
  - `reads the system setting` (AC 1): spy `isReduceMotionEnabled` → `mockResolvedValue(true)`; render; flush; `expect(result.current).toBe(true)`.
  - `follows a live change` (AC 1): resolve `false`; render; flush; `await act(async () => emit(true))`; `toBe(true)`; `emit(false)` → `toBe(false)`; `expect(add).toHaveBeenCalledWith('reduceMotionChanged', expect.any(Function))`.
  - `event beats a slower query` (Review 1): `isReduceMotionEnabled` returns a promise you resolve by hand with `false` after `emit(true)`; expect `true`.
  - `removes the listener after the last unmount` (AC 1): render two hooks, unmount one → `remove` not called; unmount the other → called once.
- [ ] **Step 4: Run it to see it fail.** `CI=1 npx jest src/shared/motion/__tests__/reduced-motion.test.tsx`. Expected: FAIL, cannot find module `../reduced-motion`.
- [ ] **Step 5: Implement** `src/shared/motion/reduced-motion.ts`: module state `current = false`, a `Set` of listeners, one `EmitterSubscription | null`, a query sequence number. `refresh()` bumps the sequence and applies `isReduceMotionEnabled()`'s result only if no newer query or event happened; an event bumps the sequence and applies. `subscribe` adds the listener and, on the first one, adds the `reduceMotionChanged` subscription and calls `refresh()`; the returned cleanup removes the subscription when the set empties. Call `void refresh()` once at module load. `useMotionReduced = () => useSyncExternalStore(subscribe, () => current)`.
- [ ] **Step 6: Run it to see it pass**, then `npx tsc --noEmit`. Expected: 4 passed; tsc clean.
- [ ] **Step 7: Write the failing setup test** `jest-setup.test.tsx` (AC 9), with no `jest.mock`, `jest.unmock` or setup of its own: imports `* as Worklets from 'react-native-worklets'`, `{ GestureDetector, GestureHandlerRootView, usePanGesture }` from `react-native-gesture-handler`, `useMotionReduced` from `../reduced-motion`.
  - `loads gestures and worklets`: `expect(typeof Worklets.scheduleOnRN).toBe('function')`; render a `G` component (`const pan = usePanGesture({})`; `<GestureHandlerRootView><GestureDetector gesture={pan}><View testID="target" /></GestureDetector></GestureHandlerRootView>`); `getByTestId('target')` exists; `renderHook(useMotionReduced)` reads `true`; after `setMotionReduced(false)` and `rerender({})` reads `false`.
  - `resets reduced motion` (runs second): `renderHook(useMotionReduced)` reads `true`.
  Run `CI=1 npx jest src/shared/motion/__tests__/jest-setup.test.tsx`. Expected: FAIL (worklets `loadUnpackersWithCode` error, or `setMotionReduced is not defined`).
- [ ] **Step 8: Wire Jest.** `jest.config.js` adds, keeping its three keys:

```js
  resolver: 'react-native-reanimated/jest/resolver',
  setupFiles: ['react-native-gesture-handler/jestSetup.js'],
  setupFilesAfterEnv: ['<rootDir>/jest/motion-setup.js'],
```

`jest/motion-setup.js` (the `mock` prefix is required by babel-jest hoisting):

```js
require('react-native-reanimated').setUpTests();

// Gesture Handler 3 calls worklets' web-only getUIRuntimeHolder in a microtask (u1 spec Problem).
jest.mock('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings', () => ({ installUIRuntimeBindings: () => {} }));

// Tests see final motion state unless they opt in (u1 spec Design 4).
let mockMotionReduced = true;
global.setMotionReduced = (reduced) => { mockMotionReduced = reduced; };
jest.mock('../src/shared/motion/reduced-motion', () => ({ useMotionReduced: () => mockMotionReduced }));
afterEach(() => { mockMotionReduced = true; });
```

`jest/motion.d.ts` declares, inside `declare global { … } export {};`:
`function setMotionReduced(reduced: boolean): void;` and
`namespace jest { interface Matchers<R, T = {}> { toHaveAnimatedStyle(style: Record<string, unknown> | Record<string, unknown>[], config?: { shouldMatchAllProps?: boolean }): R } }`
(type parameters must match `@types/jest`'s `Matchers<R, T = {}>`).
- [ ] **Step 9: Run both new tests, then the suite.** `CI=1 npx jest src/shared/motion` → 2 suites, 6 tests passed (the suite fails, not a test, if the `installUIRuntimeBindings` mock is missing). `CI=1 npx jest 2>&1 | tail -5` → Step 1 suites + 2, all passed. `npx tsc --noEmit` → clean.
- [ ] **Step 10: Commit.** `git add jest.config.js jest/ package.json package-lock.json src/shared/motion && git commit -m "u1: Jest motion setup, live reduced motion, expo-haptics"`

### Task 2: `haptics`

**Files:** Create `src/shared/motion/haptics.ts`; Test `src/shared/motion/__tests__/haptics.test.ts`

**Interfaces:** Produces `export const haptics: { tab(): void; marker(): void }`.

- [ ] **Step 1: Write the failing test.** Module mocks: `jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }))` and `jest.mock('expo-haptics', () => ({ AndroidHaptics: { Virtual_Key: 'virtual-key', Clock_Tick: 'clock-tick' }, performAndroidHapticsAsync: jest.fn(() => Promise.resolve()), selectionAsync: jest.fn(() => Promise.resolve()) }))`. Set the platform with `jest.replaceProperty(Platform, 'OS', 'android')` and restore it after each test. `beforeEach`: `requireOptionalNativeModule` returns `{}`. Tests:
  - `android tab and marker` (AC 7): `tab()` → `performAndroidHapticsAsync` called with `'virtual-key'`; `marker()` → with `'clock-tick'`; `selectionAsync` not called.
  - `ios tab and marker` (AC 7): each calls `selectionAsync` once; `performAndroidHapticsAsync` not called.
  - `web does nothing`: OS `'web'` → neither called.
  - `no native module` (AC 8): lookup returns `null` → neither called, `tab()` does not throw.
  - `lookup throws` (AC 8): lookup throws `TypeError` → `expect(() => haptics.tab()).not.toThrow()`.
  - `rejection is swallowed` (AC 8): `const caught = jest.fn(); selectionAsync.mockReturnValueOnce({ then: jest.fn(), catch: caught } as never)`; `haptics.tab()` → `expect(caught).toHaveBeenCalledWith(expect.any(Function))` and `expect(() => caught.mock.calls[0][0](new Error('x'))).not.toThrow()`. Same with `performAndroidHapticsAsync` on Android.
  - `imports with the real module absent` (AC 8): in `jest.isolateModules`, `jest.unmock('expo-haptics')` and `jest.doMock('expo', () => ({ Platform: { OS: 'ios' }, UnavailabilityError: class extends Error {}, requireOptionalNativeModule: () => null }))`, then `require('../haptics')` does not throw and `haptics.marker()` does not throw.
- [ ] **Step 2: Run** `CI=1 npx jest src/shared/motion/__tests__/haptics.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `haptics.ts`: `fire(android: AndroidHaptics)` wraps everything in `try`: return unless `requireOptionalNativeModule('ExpoHaptics') != null`; `Platform.OS === 'android'` → `performAndroidHapticsAsync(android)`, `'ios'` → `selectionAsync()`, else return; `void promise.catch(() => {})`. `haptics = { tab: () => fire(AndroidHaptics.Virtual_Key), marker: () => fire(AndroidHaptics.Clock_Tick) }`. Import `requireOptionalNativeModule` from `expo`, `Platform` from `react-native`.
- [ ] **Step 4: Run** the test, then `npx tsc --noEmit`. Expected: 7 passed; tsc clean. (`promise.catch(...)`, not `.then(undefined, …)`, so the thenable test sees it.)
- [ ] **Step 5: Commit.** `git add src/shared/motion && git commit -m "u1: haptics wrapper"`

### Task 3: `PressFeedback`

**Files:** Create `src/shared/motion/press-feedback.tsx`; Test `src/shared/motion/__tests__/press-feedback.test.tsx`

**Interfaces:** Consumes `useMotionReduced`. Produces `export function PressFeedback(props: PressableProps)`.

- [ ] **Step 1: Write the failing test.** `jest.useFakeTimers()` in `beforeEach`. Render `<PressFeedback testID="pf" nativeID="n" accessibilityRole="button" accessibilityLabel="Share" accessibilityState={{ disabled: false }} onPress={onPress} onPressIn={inFn} onPressOut={outFn} style={styleFn}><Text>Share</Text></PressFeedback>` with `styleFn = jest.fn(({ pressed }) => ({ flex: 1, borderWidth: pressed ? 2 : 1 }))`. Tests:
  - `moves on press` (AC 2): `setMotionReduced(false)`; `fireEvent(node, 'pressIn')`; advance 200 in `act` → `toHaveAnimatedStyle({ opacity: 0.9, transform: [{ scale: 0.98 }] })`; `pressOut`, advance 200 → `{ opacity: 1, transform: [{ scale: 1 }] }`.
  - `reduced is a still dim` (AC 2): default reduced; `pressIn`, no timer advance → `{ opacity: 0.7, transform: [{ scale: 1 }] }`; `pressOut` → `{ opacity: 1 }`.
  - `disabled gives nothing` (AC 2, Review 5): `disabled`; `pressIn` → `{ opacity: 1, transform: [{ scale: 1 }] }`; `fireEvent.press` → `onPress` not called.
  - `keeps the caller contract` (AC 3): `screen.getByRole('button', { name: 'Share' })` has `props.testID === 'pf'`, `props.nativeID === 'n'`; `await fireEvent.press(...)` → `onPress`, `inFn`, `outFn` each called once; while pressed `styleFn` was last called with `{ pressed: true }` and the node's style includes `{ borderWidth: 2 }` (`StyleSheet.flatten`).
  - `pressOut without pressIn` (Review 5): `fireEvent(node, 'pressOut')` → no throw, `{ opacity: 1 }`.
  - `disabled keeps the caller's dim and transform` (AC 11): `setMotionReduced(false)`; `disabled style={{ opacity: 0.8, transform: [{ translateY: 4 }] }}` → `{ opacity: 0.8, transform: [{ translateY: 4 }, { scale: 1 }] }`; `pressIn` + advance 200 → the same.
  - `composes with the caller while pressed` (AC 11): `setMotionReduced(false)`; `style={({ pressed }) => ({ opacity: 0.6, transform: [{ translateY: pressed ? 2 : 4 }] })}`; `pressIn` + advance 200 → `{ opacity: 0.54, transform: [{ translateY: 2 }, { scale: 0.98 }] }`; `pressOut` + advance 300 → `{ opacity: 0.6, transform: [{ translateY: 4 }, { scale: 1 }] }`.
  - `reduced composes too` (AC 11): default reduced; caller opacity 0.8; `pressIn` → at once, `getAnimatedStyle` (cast as in Task 4) opacity `toBeCloseTo(0.56)` (0.8 × 0.7 is not exact in floating point).
- [ ] **Step 2: Run** `CI=1 npx jest src/shared/motion/__tests__/press-feedback.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `const AnimatedPressable = Animated.createAnimatedComponent(Pressable)` at module level. Inside: `useState` `pressed`; shared values `f` (feedback factor) and `s` (scale), both start 1. Resolve `C = typeof style === 'function' ? style({ pressed }) : style`; `flat = StyleSheet.flatten(C) ?? {}`; `rest = flat.opacity ?? 1`; `moves = Array.isArray(flat.transform) ? flat.transform : []`. `useAnimatedStyle(() => ({ opacity: rest * f.get(), transform: [...moves, { scale: s.get() }] }))` (spec style rule; probed). `onPressIn`: if `disabled` skip feedback; reduced → `f.set(0.7)`; else `s.set(withTiming(0.98, 90 ms))`, `f.set(withTiming(0.9, 90 ms))`; always `setPressed(true)` and call the caller's handler. `onPressOut`: `f`, `s` back to 1 (160 ms, or set at once when reduced), `setPressed(false)`, caller's handler. `style={[C, animatedStyle]}`; spread the rest of the props.
- [ ] **Step 4: Run** the test, then `npx tsc --noEmit`. Expected: 8 passed; tsc clean.
- [ ] **Step 5: Commit.** `git add src/shared/motion && git commit -m "u1: PressFeedback"`

### Task 4: `SlidingUnderline`

**Files:** Create `src/shared/motion/sliding-underline.tsx`; Test `src/shared/motion/__tests__/sliding-underline.test.tsx`

**Interfaces:** Consumes `useMotionReduced`, `useColors` from `@/constants/theme`. Produces
`export function SlidingUnderline({ x, y, width, color }: { x: number; y: number; width: number; color?: ColorValue })`.

- [ ] **Step 1: Write the failing test.** Render inside `<View testID="host">…</View>`; the line is `screen.getByTestId('host').children[0]` (a host element; the seam has no `testID`). Assert with `toHaveAnimatedStyle`. Fake timers. Tests:
  - `first placement is in place` (AC 4, Review 2): `setMotionReduced(false)`; render `x=0 y=0 width=0`; rerender `x=10 y=40 width=50` → at once `{ left: 10, top: 40, width: 50 }`.
  - `later change slides` (AC 4): from that state rerender `x=110 width=70`; advance 110 → `left` strictly between 10 and 110 (read via `getAnimatedStyle` cast `as unknown as (n: unknown) => { left: number }`); advance 300 → `{ left: 110, width: 70 }`.
  - `reduced jumps` (AC 4): default reduced; render placed, rerender moved → new values at once.
  - `shape and access` (AC 4): style flattens to `{ position: 'absolute', height: 2 }`; `pointerEvents === 'none'`; `accessibilityElementsHidden === true`; `importantForAccessibility === 'no-hide-descendants'`; `backgroundColor` is `'#123456'` when passed, else the `accent` that `useColors()` returns (read it in a probe component rendered beside the line).
- [ ] **Step 2: Run** `CI=1 npx jest src/shared/motion/__tests__/sliding-underline.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Shared values `left`, `top`, `w` seeded from props; one `useEffect` on `[x, y, width, reduced]`: if `reduced` or the previous width was 0 → `.set(value)` each; else `.set(withTiming(value, 220 ms))` each. Keep the previous width in a ref updated in the effect. `Animated.View` with `pointerEvents="none"`, `accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"`, style `[{ position: 'absolute', height: 2, backgroundColor: color ?? colors.accent }, animated]`.
- [ ] **Step 4: Run** the test, then `npx tsc --noEmit`. Expected: 4 passed; tsc clean.
- [ ] **Step 5: Commit.** `git add src/shared/motion && git commit -m "u1: SlidingUnderline"`

### Task 5: `useDrawIn`

**Files:** Create `src/shared/motion/draw-in.ts`; Test `src/shared/motion/__tests__/draw-in.test.tsx`

**Interfaces:** Produces `export function useDrawIn(): SharedValue<number>` (`SharedValue` type from Reanimated).

- [ ] **Step 1: Write the failing test** (`renderHook`, fake timers, read `result.current.get()`):
  - `draws once` (AC 5): `setMotionReduced(false)`; reads 0; advance 350 → `> 0` and `< 1`; advance 450 → 1; `rerender({})` then advance 100 → still 1.
  - `reduced starts drawn` (AC 5): default reduced → 1 on the first read.
  - `reduced mid-way snaps` (AC 5, Review 1): `setMotionReduced(false)`; render; advance 200; `setMotionReduced(true)`; `rerender({})` (the setup mock is not reactive, so the rerender delivers it) → 1 at once.
- [ ] **Step 2: Run** `CI=1 npx jest src/shared/motion/__tests__/draw-in.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `useSharedValue(reduced ? 1 : 0)`; `useEffect` on `[reduced, progress]`: reduced → `cancelAnimation(progress); progress.set(1)`; else if `progress.get() === 0` → `progress.set(withTiming(1, 700 ms))`.
- [ ] **Step 4: Run** the test, then `npx tsc --noEmit`. Expected: 3 passed; tsc clean.
- [ ] **Step 5: Commit.** `git add src/shared/motion && git commit -m "u1: useDrawIn"`

### Task 6: `CountUp`

**Files:** Create `src/shared/motion/count-up.tsx`; Test `src/shared/motion/__tests__/count-up.test.tsx`

**Interfaces:** Produces `export function CountUp({ value, format, ...rest }: { value: number; format?: (n: number) => string } & TextProps)`.

- [ ] **Step 1: Write the failing test** (fake timers; text via `screen.getByTestId('n').props.children`):
  - `counts once` (AC 6): `setMotionReduced(false)`; `<CountUp testID="n" value={82} />` → `'0'`, `getByLabelText('82')` exists from this first render; advance 300 → `0 < Number(text) < 82`; advance 500 → `'82'`.
  - `custom format` (AC 6, Review 3): `format={(n) => n.toFixed(1)} value={41.3}` with motion → after 800 text `'41.3'`, label `'41.3'` from the start.
  - `caller label wins`: `accessibilityLabel="Score 82"` → label is `'Score 82'`.
  - `reduced is final` (AC 6): default reduced → `'82'` at once.
  - `new value shows at once` (AC 6, Q2): motion; finish; `rerender` `value={64}` → `'64'` without advancing.
  - `new value mid-count shows at once` (AC 6): motion; advance 200; `rerender` `value={64}` → `'64'` without advancing; advance 800 → still `'64'`; `jest.getTimerCount() === 0`.
  - `reduced mid-count` (Review 1): motion; advance 200; `setMotionReduced(true)`; `rerender` same props → `'82'` at once.
  - `zero` (Review 3): motion, `value={0}` → `'0'`, and no pending timers after advance 800 (`jest.getTimerCount() === 0`).
  - `unmount cancels`: motion; unmount at 200; `jest.getTimerCount() === 0`.
- [ ] **Step 2: Run** `CI=1 npx jest src/shared/motion/__tests__/count-up.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** State `shown` (starts `reduced ? value : 0`); refs `target` (the mount `value`), `done` (false), `start` (null). Effect on `[value, reduced]`: if `reduced`, `done.current` or `value !== target.current` → `done.current = true`, `setShown(value)`, return; else `start.current ??= performance.now()` (a StrictMode re-run continues, never restarts) and a `requestAnimationFrame` loop setting `target.current * (1 - (1 - f) ** 3)` with `f = min(1, (now - start) / 700)`, setting `done` at `f === 1`; cleanup `cancelAnimationFrame`. Render `<Text accessibilityLabel={format(value)} {...rest}>{format(shown)}</Text>` (caller label wins because `rest` comes after). Default `format = (n) => String(Math.round(n))`.
- [ ] **Step 4: Run** the test, then `npx tsc --noEmit`. Expected: 9 passed; tsc clean.
- [ ] **Step 5: Commit.** `git add src/shared/motion && git commit -m "u1: CountUp"`

### Task 7: Gates

- [ ] **Step 1: Unit verify.** Run the spec's `verify` command verbatim. Expected: exit 0.
- [ ] **Step 2: Full suite** (AC 9). `CI=1 npx jest 2>&1 | tail -5`. Expected: Task 1 Step 1 suites + 7, every test passed, no existing test file changed (`git diff --stat main -- '*.test.ts' '*.test.tsx'` lists only `src/shared/motion/__tests__/`).
- [ ] **Step 3: Lint.** `npx expo lint`. Expected: no errors.
- [ ] **Step 4: Bundle.** `npx expo export --platform android --output-dir "$PWD/.cache/export" && rm -rf .cache/export`. Expected: `Exported`. This proves only that the config and install do not break the bundle: no route imports `src/shared/motion/`, so the modules themselves are first bundled in the consumer units' gate 4.
- [ ] **Step 5: Doctor** (package.json changed). `npx expo-doctor`. Expected: no new failure for `expo-haptics` (a network error is an environment fault).
- [ ] **Step 6: app.json** (AC 10). `git diff --quiet main -- app.json && grep -q '"android.permission.VIBRATE"' app.json && echo ok`. Expected: `ok`.
- [ ] **Step 7: Report** to the caller: `useMotionReduced` lives in `src/shared/motion/reduced-motion.ts`; tests default to reduced motion (`setMotionReduced(false)` to opt in); Gesture Handler 3 renders in Jest only through the setup's `installUIRuntimeBindings` no-op; haptics assert via `jest.mock('@/shared/motion/haptics')`; device check (feel, live switch, a dev build rebuilt with `ExpoHaptics`) is a declared skip for the owner.
