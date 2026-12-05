---
unit: u2
intent: volo-c1-f1
depth: D2
packaging: chain A / sub-PR 2
after: [u1]
verify: bash -c 'f=src/features/scores/components/__tests__/area-motion.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; for p in "u2 AC 1 :$f" "u2 AC 2 :$f" "u2 AC 3 :$f" "u2 AC 4 :$f" "u2 AC 5 :src/shared/labs/__tests__/root-layout.test.tsx" "u2 AC 6 :$f" "u2 AC 7 :$f" "u2 AC 8 :$f" "u2 AC 9 :$f" "u2 AC 10 :$f" "u2 AC 11 :$f"; do grep -q "${p%%:*}" "${p#*:}" || { echo "VERIFY missing test ${p%%:*}"; exit 1; }; done; CI=1 npx jest src/features/scores src/shared/labs/__tests__/root-layout.test.tsx && npx tsc --noEmit'
merge: hold
---

# u2: Area: sliding draggable driver panel, chips underline, driver haptic, first view, press feedback

## Problem

On Area detail the driver panel appears and vanishes at once and cannot be dragged, the area chip underline jumps, a driver tap has no haptic, the score and charts appear fully drawn, and taps answer unevenly (the back button gives nothing).

This supersedes one volo-c1 decision (`2026-12-05-volo-c1/05-area-marker-panel.md`: "No slide animation, swipe to dismiss"). Its AC 3 (Close, scrim and hardware back remove the panel; the back subscription goes) still holds, now after the exit animation. Its AC 5 (an area change closes the panel) holds unchanged.

## Approaches (panel motion)

| Way | Trade-off | Pick |
|---|---|---|
| One shared `translateY` for entrance, drag and exit; `onClose` runs when the exit finishes | Exit continues from the finger; testable in Jest; the parent's removal is delayed by 200 ms | yes |
| Reanimated `entering` / `exiting` layout animations | Removal stays immediate, but on the New Architecture a plain parent does not wait for a child's exit, and the handover from a drag is only visible on a device | no |
| A bottom-sheet library or a `Modal` | New dependency, or the panel stays above the pushed Labs view (rejected in volo-c1) | no |

## Relies on u1

As u1's spec and plan define them: `PressFeedback`, `SlidingUnderline`, `CountUp`, `useDrawIn`, `haptics` and `useMotionReduced` from `@/shared/motion/` (`press-feedback`, `sliding-underline`, `count-up`, `draw-in`, `haptics`, `reduced-motion`). u1 also owns the Jest wiring (resolver, Gesture Handler `jestSetup.js`, `setupFilesAfterEnv`): reduced motion reads `true` in every test unless it calls `setMotionReduced(false)`.

- `PressFeedback` puts the caller's `style` and accessibility props on one host node with no wrapper, and composes with a caller's resting `opacity` and `transform`.
- `SlidingUnderline` is a 2 dp bar with its top-left at (`x`, `y`), in place on mount, sliding on later changes.

A gap goes back to u1; do not work around it here.

## Change

### Driver panel (`marker-panel.tsx`)

Layout: the grabber and the head row (name, Close) move out of the `ScrollView` into a header `View` above it; that header is the drag region. The `ScrollView` keeps the rest, with `flexShrink: 1`, so it still scrolls inside `maxHeight: '85%'`. The header takes `paddingTop: 8` and `paddingHorizontal: 20`; the scroll content keeps `paddingHorizontal: 20` and the bottom padding. At rest the panel looks as before. The panel `View` itself becomes the `Animated.View` (no wrapper, so the percentage height still resolves). Shared values are read and written with `.get()` / `.set()` (React Compiler is on). Every `withTiming` in this unit passes `reduceMotion: ReduceMotion.Never`; `useMotionReduced()` is the only switch. If it turns true while the panel is mounted and not closing, the panel is set to rest. The sheet and the scrim's animated view carry `testID` `marker-panel-sheet` and `marker-panel-scrim`.

| Event | Motion on | Reduced motion |
|---|---|---|
| open | `translateY` from the window height to 0, 250 ms, ease out | at 0 at once |
| Close, scrim, hardware back | `translateY` to the panel height, 200 ms, then `onClose` | `onClose` at once |
| drag down | panel follows the finger, never above rest | same (direct manipulation) |
| release past the threshold | continues down from the finger, then `onClose` | `onClose` at once |
| release short, or cancelled | back to 0, 200 ms | 0 at once |
| area id change, or panel unmounted otherwise | removed at once, no exit | same |

- The scrim fades with the panel: opacity `1 - clamp(translateY / height, 0, 1)` on an animated view around the scrim `Pressable`.
- `height` comes from the panel's `onLayout` (every event updates it) and starts as the window height. The entrance does not wait for a layout event.
- One close path, `requestClose`, serves Close, scrim, back and drag. A `closing` shared value makes later calls and later drag updates no-ops; the overlay keeps catching touches until removal. While closing, hardware back still returns `true`. `requestClose` must not change identity because closing started (the back subscription would be re-added).
- `onClose` is reached with `scheduleOnRN` (`react-native-worklets`) from the `withTiming` callback, whether or not it reports `finished`, so a cancelled exit cannot leave a stuck panel.
- Gesture: `usePanGesture` + `GestureDetector` (gesture-handler 3.3), `testID: 'marker-panel-drag'`, `activeOffsetY: 8` (downward only, so a tap on Close still presses). Worklet callbacks; `onUpdate` sets `max(0, translationY)`; `onDeactivate` decides.
- Threshold, as an exported worklet `shouldDismiss(translationY, velocityY, height)`: true only if `translationY > 0` and (`velocityY > 800` or (`translationY > height / 3` and `velocityY > -800`)). A cancelled gesture never dismisses.

### Gesture root

`src/app/_layout.tsx` wraps its whole returned tree in `GestureHandlerRootView testID="gesture-root"` (default style is `flex: 1`). Gesture-handler 3.3 throws in development for a `GestureDetector` outside it, so tests that open the panel wrap `AreaScreen` in it. This unit changes no Jest config.

### Chips underline (`area-screen.tsx`, `AreaChips`)

Each chip's `onLayout` stores its latest `{x, y, width, height}` by area id (read `nativeEvent.layout` before the state setter; nothing is latched on the first event, so order and timing on Android do not matter). Once the selected chip has a box, the last child of the tablist is `<SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={STATUS_COLOR[status]} />`. Chips keep `borderBottomWidth: 2`; the border carries the status color only while the selected chip has no box, otherwise `transparent`. With wrapped chips the underline travels between rows by its `y`.

### First view (Q1: Area score and charts; Q2: once per screen mount)

- Score: `CountUp value={score}` with the current score style. An area change on the same screen mount must not count again: once the area differs from the first one shown, `AreaDetail` renders a plain `Text` for the rest of that mount (also back on the first area). Potential, percentile and deltas are static.
- `DriverBars` calls `useDrawIn()` once; each bar (`testID="driver-bar"`) scales `scaleX` 0→1 from the centre line (`transformOrigin` `right` for negative points, `left` otherwise).
- `DistributionCurve` and `HistoryChart` each call `useDrawIn()` and lay a cover over the `Svg`: absolute fill, `colors.surface`, `transformOrigin: 'right'`, `scaleX: 1 - progress`, `pointerEvents="none"`, `testID="chart-cover"`. This reveals left to right without animating SVG props. The `Svg` accessibility labels are untouched.
- These components stay mounted across an area change (driver rows remount, `DriverBars` does not), so nothing replays.

### Press feedback and haptic

- `PressFeedback` replaces `Pressable` for: Back to scores, driver rows, `WHAT MOVES IT` links, `Share this with my doctor`, panel Close, `See in Labs`. Their `pressed` styles and function styles are removed. Not for chips or the scrim. Q3 names no inert button in this unit.
- Q4: a driver row press calls `haptics.marker()` once, then opens the panel. Chips, Close, scrim, back, drag, `See in Labs`, share and action links call no haptic.

## Acceptance criteria

- AC 1: With motion on, opening a driver starts the panel off screen and animates it to rest. Close, the scrim and hardware back each animate it out and then remove it; the back handler returns `true`, makes no router call, and its one subscription is removed with the panel. A second close during the exit calls nothing more.
- AC 2: With reduced motion, the panel opens at rest and Close, scrim and back remove it at once; no timing animation is started.
- AC 3: A drag released past a third of the panel height, or flung down faster than 800 pt/s, removes the panel. A short slow drag, a drag flung back up and a cancelled drag leave it. The drag is attached to the header region only.
- AC 4: An area change while the panel is open removes it at once, and it stays closed on return.
- AC 5: The root layout renders its tree inside `GestureHandlerRootView`.
- AC 6: Before layout there is no sliding underline and the selected chip has its status border. After chip layouts there is one underline with the selected chip's `x`, `width`, `y + height - 2` and status color, and all chip borders are transparent. After an area change it takes the new chip's box, including one on a second row. A repeated layout with new numbers moves it.
- AC 7: On first view the area score renders through `CountUp`; after an area change, and after returning, it is plain text with the right score. Each chart has its draw-in (two covers and scaled driver bars), and an area change does not call a new `useDrawIn` instance.
- AC 8: Each driver row press calls `haptics.marker()` once; chips, Close, `See in Labs`, share and action links call no haptic.
- AC 9: The six targets above render through `PressFeedback`; chips and scrim do not.
- AC 10: Mid-animation states. At draw progress 0 and 0.5, every driver bar has `scaleX` equal to the progress, with `transformOrigin` `right` for negative points and `left` otherwise, and both chart covers have `scaleX` `1 - progress` with origin `right`. During a drag on a 400 high panel, an update of `translationY` 100 puts the sheet at `translateY` 100 and the scrim at opacity 0.75; a following upward update of -50 puts them at 0 and 1.
- AC 11: West of UTC with motion on and tests drawn on the first of February, May, August and November, the history months read `FEB`, `MAY`, `AUG`, `NOV`, the score delta reads `SINCE AUG` and the Hemoglobin panel reads `+0.1 VS AUG`: date-only `drawnOn` still goes through `monthShort` / `monthOf`. The existing u5 AC 7 and `AC 9 test months…` tests stay green.

## Device checks (owner, declared skip)

Android: the panel slides in and out; drag from the grabber or name closes it, a short drag springs back; long content still scrolls at a large font; Close still taps. The chip underline sits right on first open, on a second-row chip and at a large font. Charts draw and the score counts once. A driver tap vibrates on a build containing `ExpoHaptics`. With reduced motion on, nothing slides or counts.

## Renders

`render.sh` sets all three Android animation scales to 0; React Native's `AccessibilityInfo` reads `TRANSITION_ANIMATION_SCALE` 0 as reduced motion, which u1's `useMotionReduced` follows (primed at import; primitives snap if it arrives late). So `area`, `area-marker` and `area-marker-out` capture the end state. They must match a capture taken before the first edit. A hidden bar, a covered chart or a part-way score means the reduced-motion path is wrong, not that the flow needs a delay.

## Implementation

Test first (superpowers:test-driven-development). No `.skip`; dates only through the local `new Date(y, m, d, h)` constructor. `S` is `src/features/scores/components`. Existing tests keep every assertion; their only edit is the gesture root wrapper (u1's reduced-motion default gives them final states and immediate close).

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | none | Guard capture before any edit; keep copies of the three PNGs (repo profile §23). Needs the installed debug APK; exit 4 is reported to the owner. | `bash scripts/visual/render.sh area area-marker area-marker-out` |
| 2 | `S/__tests__/area-motion.test.tsx` (new) | AC 1-4 and 6-11, each title starting `u2 AC <n> `. First line `/** @jest-environment ./jest/time-zone-environment.js */`; AC 11 in a `describe` that sets and restores `America/Los_Angeles` as `marker-panel.test.tsx` does. Providers and router/safe-area mocks as there, plus the gesture root. Motion tests call `setMotionReduced(false)` before render and, after the data loads, use `jest.useFakeTimers()` and advance inside `act` (async advance, so the `scheduleOnRN` callback lands); AC 2 keeps the default. Mock `PressFeedback` as `Pressable` with `nativeID="press-feedback"`; `SlidingUnderline` as a `View testID="underline"` keeping props; `CountUp` as `Text testID="count-up"`; `useDrawIn` as a counted `useSharedValue(mockProgress)`, `mockProgress` set per test (0, 0.5; default 1); `jest.mock('@/shared/motion/haptics')`. Spy `withTiming` by mocking `react-native-reanimated` as the actual module (keeping `default`) with `withTiming: jest.fn(actual.withTiming)`. Drive layout with `fireEvent(node, 'layout', …)` (sheet height 400). Releases use `fireGestureHandler`; mid-drag states use `createGestureController` (`begin`, `activate`, `update`), both on `getByGestureTestId('marker-panel-drag')` from `react-native-gesture-handler/jest-utils`. Assert transforms and opacity with `toHaveAnimatedStyle`, origins on the flattened style. | `CI=1 npx jest S/__tests__/area-motion.test.tsx`: fails |
| 3 | `src/shared/labs/__tests__/root-layout.test.tsx` | Add `u2 AC 5`: `getByTestId('gesture-root')` contains the `ok` probe. | `CI=1 npx jest src/shared/labs/__tests__/root-layout.test.tsx`: new test fails |
| 4 | `src/app/_layout.tsx` | Wrap in `GestureHandlerRootView`. | rerun row 3: passes |
| 5 | `S/marker-panel.tsx` | Header region, `requestClose`, shared values, pan gesture, `shouldDismiss`, animated scrim and panel, `PressFeedback` on Close and `See in Labs`; back handler calls `requestClose`. Keep the focus-scope comment. | `npx tsc --noEmit`: clean |
| 6 | `S/area-charts.tsx` | `PressFeedback` driver rows; bar scale; chart covers; drop `pressed`. | `npx tsc --noEmit`: clean |
| 7 | `S/area-screen.tsx` | Chips boxes and underline; `CountUp` rule; haptic in `onDriver`; `PressFeedback` on back, share, actions; drop `pressed`. | rerun row 2: passes |
| 8 | `S/__tests__/marker-panel.test.tsx`, `S/__tests__/area-screen.test.tsx` | Gesture root wrapper in `show`; nothing else. | `verify:` command passes |
| 9 | all | Whole suite, lint, repo build gate 4 (the root layout reaches past `verify`). | `CI=1 npx jest`, `npx expo lint`, `npx expo export --platform android --output-dir .cache/export` pass; delete `.cache/export` |
| 10 | none | Render again and compare each state with row 1 (repo profile §23 Compare): no visible difference. | `bash scripts/visual/render.sh area area-marker area-marker-out` |
