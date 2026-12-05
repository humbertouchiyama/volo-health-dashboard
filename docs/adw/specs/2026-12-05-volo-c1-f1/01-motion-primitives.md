---
unit: u1
intent: volo-c1-f1
depth: D3
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'd=src/shared/motion/__tests__; for f in $d/press-feedback.test.tsx $d/sliding-underline.test.tsx $d/count-up.test.tsx $d/draw-in.test.tsx $d/haptics.test.ts $d/reduced-motion.test.tsx $d/jest-setup.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; grep -q "\"expo-haptics\"" package.json || { echo "VERIFY missing expo-haptics"; exit 1; }; CI=1 npx jest src/shared/motion && npx tsc --noEmit'
merge: hold
---

# u1: Shared motion and haptics primitives

## Problem

Volo has no shared motion. `src/` imports neither Reanimated nor Gesture Handler (both installed:
`react-native-reanimated` 4.7.1, `react-native-worklets` 0.13.0, `react-native-gesture-handler` 3.3.0),
`expo-haptics` is not installed, and the only reduced-motion handling is `usePulse` in
`src/shared/ui/load-states.tsx`. Units u2 to u6 add press feedback, sliding underlines, first-view
draw-in and count-up, and haptics to every screen. They need one set of primitives, with reduced
motion handled inside them, and a Jest setup in which any test can import a Reanimated module.

Measured on main 6a5ba94 (probes run outside the repo against its `node_modules`):
- Importing `react-native-reanimated` under the current `jest.config.js` fails
  (`Cannot read properties of undefined (reading 'loadUnpackersWithCode')`, from worklets' native
  file). With `resolver: 'react-native-reanimated/jest/resolver'`, `setupFiles` + the gesture-handler
  `jestSetup.js`, and `setUpTests()` after the env, the full suite stays 54 suites / 1107 tests
  green, `withTiming` advances under `jest.useFakeTimers()` (0 → 0.5 → 1), `toHaveAnimatedStyle`
  works, and an `Animated.createAnimatedComponent(Pressable)` handles `pressIn` and `fireEvent.press`.
- Rendering a `GestureDetector` (gesture-handler 3.3 `usePanGesture`) under that setup passes its
  tests but fails the suite afterwards: `installUIRuntimeBindings` runs in a microtask and calls
  worklets' web `getUIRuntimeHolder` ("not supported on web"). Mocking
  `react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings` to a no-op in
  the setup fixes it (the `src/` path does not; Jest loads `lib/module`); full suite still 1107 green.
- Reanimated's `useReducedMotion()` is **not live**: 4.7.1 `src/hook/useReducedMotion.ts` returns a
  module constant read at app start ("doesn't cause your components to rerender").
  `AccessibilityInfo` has `reduceMotionChanged` (iOS and Android), and the Jest preset mocks both
  `isReduceMotionEnabled` (resolves `false`) and `addEventListener` as `jest.fn`.
- `expo-haptics` 58.0.8 `src/ExpoHaptics.ts` is `requireOptionalNativeModule('ExpoHaptics')`, so the
  import never throws. `selectionAsync` rejects with `UnavailabilityError` when the module is absent;
  `performAndroidHapticsAsync` calls `ExpoHaptics.performHapticsAsync` unguarded (rejects with a
  `TypeError`). Android `HapticsTypes.kt` throws `HapticTypeNotSupportedException` below each type's
  `addedInSdk`: only `clock-tick`, `context-click`, `keyboard-tap`, `long-press`, `virtual-key` are
  safe at minSdk 26 (`app.json`); `confirm`/`reject`/`gesture-*` need API 30, `segment-tick` and
  `toggle-*` API 34. `selectionAsync`/`impactAsync` on Android go through `Vibrator`, which needs the
  blocked `VIBRATE` permission. `performHapticsAsync` uses `View.performHapticFeedback` (no permission).
- 27 production `Pressable`s pass `style` as a function of `{ pressed }`; none passes a `ref`.
- The TS types of `getAnimatedStyle` and the jest utils resolve to the web stubs (`(): void`), and
  `toHaveAnimatedStyle` is not declared for `tsc`.

## Design

Chosen, with the options rejected:

1. **Reduced-motion source.** `useMotionReduced()` in `src/shared/motion/reduced-motion.ts`: one
   module store over `AccessibilityInfo` (`isReduceMotionEnabled` primed at import and on first
   subscriber, `reduceMotionChanged` listener while anyone subscribes), read through
   `useSyncExternalStore`. It **updates live**. Rejected: Reanimated `useReducedMotion` (read once at
   start, see above); a per-hook `useEffect` + state (every mount starts `false` for one tick).
   Every primitive animation passes `reduceMotion: ReduceMotion.Never`, so Reanimated's start-time
   flag cannot freeze motion after the user turns reduced motion off; our hook decides.
2. **Press feedback.** `Animated.createAnimatedComponent(Pressable)`, one host node, the caller's
   `style` (object, array or `({ pressed })` function) resolved with a tracked `pressed` state and
   followed by an animated style that **composes** with it (style rule below), so resting dims
   (`done-screen.tsx` 0.6, `manage-screen.tsx`/`blocked-view.tsx` 0.8) and caller transforms survive.
   Rejected: emitting no animated keys at rest (Reanimated keeps the last applied value on the node,
   so a removed key does not reliably restore the caller's); appending a plain opacity/scale (overrides
   the caller's). Also rejected: a wrapper `Animated.View` (changes layout of `flex`
   rows); gesture-handler 3 `Pressable` (new API and event model, unlike the RN `Pressable` that the
   95 existing `fireEvent.press` calls drive); a static pressed style (no motion at all).
3. **Count-up.** A JS `requestAnimationFrame` loop with `performance.now()` and `useState` (one Text,
   ~42 renders once per mount). Rejected: a Reanimated reaction calling back to JS (extra worklet
   plumbing, `scheduleOnRN` unproven in Jest); an animated `TextInput` (breaks text queries and
   `accessibilityLabel`). Probe: the loop runs under fake timers (0 → between → final). The count
   only ever runs toward the value seen at mount; any other value, or reduced motion, ends it for
   that mount and shows the value at once (a mid-count change never restarts a count). The start
   time lives in a ref, so a StrictMode effect re-run continues the count instead of restarting it.
4. **Tests see final state by default.** `jest/motion-setup.js` mocks `reduced-motion` to `true` for
   every test file and installs a global `setMotionReduced(reduced)` (reset to `true` after each
   test, immune to `jest.resetAllMocks`). Existing screen tests then see final numbers, drawn charts
   and in-place underlines with no edit. A motion test calls `setMotionReduced(false)`; a file may
   still `jest.mock` the module itself (u6 does). Rejected: real hook by default (`CountUp` shows
   `0` in every existing score test, so u2 to u4 would rewrite assertions). Probe: setup mock,
   setter, reset after `resetAllMocks`, and a per-file `jest.unmock` all behave.
5. **Haptics.** Per call: return unless `requireOptionalNativeModule('ExpoHaptics')` is non-null;
   Android `performAndroidHapticsAsync`, iOS `selectionAsync`, anything else nothing; sync throw and
   async rejection both swallowed. `tab` = `AndroidHaptics.Virtual_Key` (key press, as system nav),
   `marker` = `AndroidHaptics.Clock_Tick` (lighter list tick), both API 1. Rejected: `Segment_Tick`,
   `Confirm` (throw below API 34 / 30); `selectionAsync` on Android (needs `VIBRATE`).
6. **Jest wiring** lives in `jest.config.js` + `jest/` so u2 to u6 edit no config (also Gesture
   Handler's `jestSetup.js` and the `installUIRuntimeBindings` no-op, which u2's pan gesture needs).
   `jest-setup.test.tsx` proves it with no local mocks. A `jest/motion.d.ts` declares
   `setMotionReduced` and the `toHaveAnimatedStyle` matcher for `tsc`.

## Decided answers

- Q1: the primitives serve the listed first-view animations; u1 itself animates no screen.
- Q2: `useDrawIn` and `CountUp` run once per mount; a later `value` change shows at once.
- Q3: `PressFeedback` gives feedback whenever `disabled` is not true, with or without `onPress`.
- Q4: `haptics.tab()` and `haptics.marker()` are the only two haptic calls; no other API.
- Triage: reduced motion = final state at once, underline jumps, press feedback a non-moving opacity
  change, haptics stay; VIBRATE stays blocked; no-op without `ExpoHaptics`.

## The change

New, in `src/shared/motion/` (named exports, seam signatures unchanged):

| File | Export | Behaviour |
|---|---|---|
| `reduced-motion.ts` | `useMotionReduced(): boolean` | live store above |
| `press-feedback.tsx` | `PressFeedback(props: PressableProps)` | style rule below. Feedback factor `f` and scale `s` are 1 at rest. pressIn: `f` → 0.9 and `s` → 0.98, `withTiming` 90 ms; pressOut back to 1 in 160 ms. Reduced: `f` = 0.7 while pressed, set at once, `s` stays 1. `disabled`: `f` and `s` stay 1. Caller `onPressIn`/`onPressOut` still called; every other prop passed through |
| `sliding-underline.tsx` | `SlidingUnderline({ x, y, width, color? }: { x: number; y: number; width: number; color?: ColorValue })` | absolute, 2 dp tall, `left: x`, `top: y`, `width`; default color `useColors().accent`; `pointerEvents="none"`, hidden from accessibility. First measured placement (previous width 0) and any change under reduced motion are set at once; later changes slide in 220 ms |
| `draw-in.ts` | `useDrawIn(): SharedValue<number>` | 0 → 1 in 700 ms on mount; 1 from the first render under reduced motion; snaps to 1 if reduced turns on mid-way; never restarts in one mount. Read with `.get()` |
| `count-up.tsx` | `CountUp({ value, format, ...TextProps }: { value: number; format?: (n: number) => string } & TextProps)` | shows `format(0)` then counts to `format(value)` in 700 ms; `accessibilityLabel` is `format(value)` from the first frame unless the caller passes one; reduced: final at once; a `value` other than the mount value shows at once, also mid-count, and the count never restarts; unmount cancels the frame. Default `format` = `String(Math.round(n))` |
| `haptics.ts` | `haptics: { tab(): void; marker(): void }` | as Design 5 |

**PressFeedback style rule.** The node's style is `[C, A]`. `C` is the caller's style, resolved
with `{ pressed }` when it is a function. `A` = `{ opacity: (flatten(C).opacity ?? 1) × f, transform:
[...(flatten(C).transform if an array, else []), { scale: s }] }`. At rest and while disabled the node
shows exactly the caller's opacity and transforms (plus `scale: 1`). A string `transform` is not
composed (none in `src/`).

Easing for every timed animation: `Easing.out(Easing.cubic)` (count-up: `1 - (1 - f) ** 3`).
Shared values are read and written with `.get()`/`.set()` (React Compiler is on).

Jest: `jest.config.js` gains `resolver`, `setupFiles`, `setupFilesAfterEnv`; new `jest/motion-setup.js`
and `jest/motion.d.ts`; tests also `reduced-motion.test.tsx` and `jest-setup.test.tsx`. `package.json`/`package-lock.json`: `expo-haptics` via `npx expo install`
(~58.0.8). `app.json` does not change; it still lists `android.permission.VIBRATE` in
`blockedPermissions`.

Consumer test recipes (for u2 to u6, also in the reply): motion on → `setMotionReduced(false)` before
render, `jest.useFakeTimers()`, advance inside `act`; assert haptics with
`jest.mock('@/shared/motion/haptics')` (automock gives `jest.fn` members).

## Acceptance criteria

- AC 1: `useMotionReduced()` (real module) returns what `isReduceMotionEnabled` resolves, follows a
  later `reduceMotionChanged` event without remount, and removes its listener after the last unmount.
- AC 2: `PressFeedback` with motion: after `pressIn` and 200 ms the node has `scale 0.98` and opacity
  0.9; after `pressOut` and 200 ms `scale 1` and opacity 1. Reduced: right after `pressIn`, opacity
  0.7 and `scale 1`. `disabled`: no change and `onPress` not called.
- AC 3: `PressFeedback` keeps the caller's contract: `onPress`, `onPressIn`, `onPressOut` called once
  per event; a `({ pressed })` style gets `pressed: true` while pressed; `testID`, `nativeID`,
  `accessibilityRole`, `accessibilityLabel`, `accessibilityState` land on the node found by role.
- AC 4: `SlidingUnderline`: first placement after width 0 is in place at once; a later `x`/`width`
  change is between old and new at 110 ms and at the new value after 300 ms; under reduced motion a
  change is at the new value at once; it is 2 dp tall, `pointerEvents="none"`, hidden from
  accessibility, and uses `color` or the theme accent.
- AC 5: `useDrawIn()` with motion reads 0, then strictly between 0 and 1 at 350 ms, then 1 at 800 ms,
  and a rerender does not restart it; reduced reads 1 on the first render; reduced turning on
  mid-way reads 1 at once.
- AC 6: `CountUp value={82}` with motion shows `0`, then a number strictly between 0 and 82 at 300 ms,
  then `82` after 800 ms; its `accessibilityLabel` is `82` from the first render; a custom `format`
  is used for text and label; reduced shows `82` at once; a new `value` shows at once, both after
  the count and mid-count (at 200 ms `value={64}` shows `64` at once and still `64` 800 ms later).
- AC 7: `haptics.tab()`/`marker()` on Android call `performAndroidHapticsAsync('virtual-key')` /
  `('clock-tick')` and never `selectionAsync`; on iOS call `selectionAsync` once each.
- AC 8: with `requireOptionalNativeModule('ExpoHaptics')` null, `haptics.ts` imports with the real
  `expo-haptics`, and `tab()`/`marker()` call nothing and throw nothing; a throwing lookup does not
  throw; the haptic promise always gets a `catch` handler that itself does not throw.
- AC 9: `jest-setup.test.tsx`, with no local mocks or setup, imports `react-native-worklets` and
  `react-native-gesture-handler`, renders a `GestureDetector` (`usePanGesture`) inside
  `GestureHandlerRootView` and finds its child, and the suite passes; in its first test
  `useMotionReduced()` reads `true`, then `false` after `setMotionReduced(false)`; in its second test
  it reads `true` again. The full suite keeps every existing test and assertion (file count +7).
- AC 11: `PressFeedback` follows the style rule: `disabled` with caller style
  `{ opacity: 0.8, transform: [{ translateY: 4 }] }` shows `{ opacity: 0.8, transform: [{ translateY:
  4 }, { scale: 1 }] }` before and after `pressIn` + 200 ms; enabled with caller
  `({ pressed }) => ({ opacity: 0.6, transform: [{ translateY: pressed ? 2 : 4 }] })` shows opacity
  0.54 and `[{ translateY: 2 }, { scale: 0.98 }]` pressed, and 0.6 and `[{ translateY: 4 },
  { scale: 1 }]` 300 ms after release (probed).
- AC 10: `package.json` has `expo-haptics` at the version `npx expo install` picks; `app.json` is
  byte-identical to main.

## Out of scope and declared limits

No screen uses the primitives here (u2 to u6). No `GestureHandlerRootView` in the app (u2). No
route imports `src/shared/motion/`, so the export gate (repo-profile §5 gate 4) proves nothing about
these modules; the first bundle check of them (worklets Babel transform included) is in the
consumer units' gate 4. Jest runs
Reanimated in JS mode and mocks native haptics: real frame rate, the feel of the haptics and the
live reduced-motion switch on a device are a **declared skip** for the owner, on a development build
rebuilt after `expo-haptics` is added (the installed `Pixel_8` debug build lacks `ExpoHaptics`, where
`haptics` must stay silent).
