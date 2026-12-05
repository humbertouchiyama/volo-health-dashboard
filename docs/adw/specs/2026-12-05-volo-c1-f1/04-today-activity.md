---
unit: u4
intent: volo-c1-f1
depth: D2
packaging: chain A / sub-PR 4
after: [u1]
verify: bash -c 'for f in src/features/today/components/__tests__/today-motion.test.tsx src/features/activity/components/__tests__/activity-motion.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/features/today src/features/activity && npx tsc --noEmit'
merge: hold
---

# u4: Today and Activity: press feedback, metric underline, first view

## Problem

On Today and Activity most controls give no response to a touch (only the mover rows dim), the metric
tab underline jumps between Steps, Heart and Sleep, and the score map, the three Today bars and the
Activity chart appear fully drawn.

## Approved answers

- Q1: on first view, the Today score map and activity bars and the Activity metric chart animate. Today
  mover sparklines stay static. Nothing here counts up, so this unit does not use `CountUp`.
- Q2: first view is once per screen mount. A view that is swapped out and back on the same screen does not
  draw again.
- Q3: buttons that do nothing (Profile, Log a session) get press feedback.
- Q4: metric tabs and score-map areas stay silent. This unit calls no haptics.
- Q5 (delegated by the owner): the Today activity bars start their draw when the activity block scrolls
  into view, still once per screen mount.

## Approaches

| Surface | Considered | Pick |
|---|---|---|
| Score map | (a) scale or fade the whole `Svg`; (b) grow the current polygon and its nodes from the centre | (b). (a) moves rings, labels and the invisible targets' drawing, and does not read as data drawing in |
| Today bars | (a) animate `width`; (b) animate `scaleX` from the left edge | (b). No layout per frame, and the static `width` keeps its value |
| Metric chart | (a) grow every bar, dot and segment; (b) one left-to-right reveal around the chart | (b). One wrapper covers all three chart types, with no per-mark hooks and no change to the `Svg` |

## Seam used (u1)

`PressFeedback`, `SlidingUnderline`, `useDrawIn`, imported from `@/shared/motion/<file>`. The draw-in
value is read with `.get()`, never `.value` (React Compiler). Reduced motion needs no branch here: u1 makes
`useDrawIn` read 1 at once, the underline jump and press feedback not move.
This unit relies on:

- `PressFeedback` hands every `PressableProps` value (`style` in any form, `testID`, `accessibility*`,
  `hitSlop`) to the element that carries the role, and composes with a caller's resting `opacity` and
  `transform`.
- `SlidingUnderline`: `y` is its top edge, it is 2 dp tall, and its first mount does not slide.
- u1's Jest setup lets any test import a module that uses Reanimated, and reads reduced motion as `true`
  unless the test calls `setMotionReduced(false)`.

## The change

### Once per screen (`today-screen.tsx`, `score-map.tsx`)

`TodayView` swaps `TodayReady` for `TodayOffline` and back on a refetch, so a mount of a surface is not a
mount of the screen. `TodayView` stays mounted through the swap and holds the record:

- `score-map.tsx` exports `createDrawMemory()` (`has(id)`, `mark(id)` over one `Set`) and
  `useAlreadyDrawn(memory, id)`: it reads `has(id)` once, in a `useState` initializer, and marks `id` in an
  effect. Ids: `map`, `steps`, `zone2`, `sleep`.
- `TodayView` creates the memory once (`useState(createDrawMemory)`) and passes it through `TodayReady` to
  `ScoreMap` and `TodayActivityBlock`.
- A surface already drawn renders final from its first frame: its worklet uses
  `still ? 1 : draw.get()`.

### Press feedback

`Pressable` becomes `PressFeedback`, props unchanged, at these nine sites:

| File | Controls |
|---|---|
| `today-header.tsx` | Profile and settings |
| `today-screen.tsx` | Open, mover rows. Drop the mover's own `pressed` style and `styles.pressed`, so the effect is not doubled |
| `today-activity.tsx` | All activity, the stat tiles (one JSX site), coaching row |
| `activity-screen.tsx` | source line |
| `session-list.tsx` | Log a session |
| `sleep-no-data.tsx` | Which devices work? |

The merge with #49 added one more, outside AC 1's nine: the health-gap line (`HealthGapLine`, `today-activity.tsx`).

Stays a plain `Pressable`: the eight score-map area targets, the age disc target (all invisible), and
the metric tabs (they get the underline).

### Score map draws in (`score-map.tsx`)

- `ScoreMap` calls `useDrawIn()` once and `useAlreadyDrawn(memory, 'map')`.
- Only the current-test polygon and its eight nodes grow from the centre (`C`, `C`). Rings, spokes,
  previous polygon, labels, scores, centre disc and age texts are static.
- The polygon becomes an animated `Path`: react-native-svg's `Polygon` turns `points` into `d` in JS,
  which a UI-thread update of `points` would skip.
- Static `d`, `cx`, `cy` keep today's final values; `animatedProps` override them. Worklets use plain
  numbers computed on the JS side and call none of `radius`, `point` or `polygon`.

```tsx
const AnimatedPath = Animated.createAnimatedComponent(Path);
// in a small component:
const grow = useAnimatedProps(() => {
  const p = still ? 1 : draw.get();
  return { d: `M${ends.map(({ x, y }) => `${(C + (x - C) * p).toFixed(1)},${(C + (y - C) * p).toFixed(1)}`).join(' ')}z` };
});
```

### Activity block seen (`today-screen.tsx`)

- `TodayReady` holds `seen`: set once, never cleared.
- It keeps three numbers in a ref: viewport height (`ScrollView` `onLayout`, `testID="today-scroll"`), scroll
  offset (`onScroll`, `scrollEventThrottle={16}`, starts at 0) and the block's top (`onLayout` of a new
  unstyled `View`, `testID="today-activity"`, a direct child of the `ScrollView` around
  `TodayActivityBlock`).
- Every one of the three events stores its number, then sets `seen` if height and top are both known and
  `offset + height > top`. Android gives no useful layout order, so no single event decides, and a later
  layout is checked again. A screen tall enough to show the block needs no scroll.
- `onScroll` is `undefined` once seen. `seen` is passed to `TodayActivityBlock`, then to each `Stat`.

### Today bars draw in (`today-activity.tsx`)

The health read can land after the screen is ready, so the draw starts when a bar first has a width and the
block has been seen:

- Until both have been true in this mount of `Stat`: a plain `View` with today's static width.
- From then on, `DrawnFill`, latched in `Stat` state: it stays mounted when the width returns to
  `0%` (a `permissionDenied` answer nulls activity, and a later read can restore it).
- `DrawnFill` calls `useDrawIn()` and `useAlreadyDrawn(memory, id)` and animates
  `transform: [{ scaleX }]` on an `Animated.View` with `transformOrigin: 'left'`. Same `testID`, static
  `width` and colour.

### Activity chart draws in (`metric-chart.tsx`)

- `MetricSection` calls `useDrawIn()` once. It mounts only when data is ready, so the loading skeleton
  does not use up the draw. Switching tabs does not replay it. The worklet reads `draw.get()`.
- One `Animated.View` (`testID="metric-reveal"`, `overflow: 'hidden'`, animated
  ``width: `${draw.get() * 100}%` ``) wraps the three conditional charts. The `Svg` keeps its explicit
  width, so it is clipped, not squeezed. `SleepNoData` is outside it.

### Metric underline (`metric-chart.tsx`)

- Each tab stores its `onLayout` box by metric id. Read `nativeEvent.layout` before the state updater.
- With a box for the selected tab, render inside the tab list
  `<SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={colors.accent} />`
  and make every tab's `borderBottomColor` transparent.
- Without it (Android may lay out late, and Jest never does), no underline is mounted and the selected
  tab keeps its accent border. So there is never a frame without a mark, nor a slide in from x = 0.
- Selection from a Today tile (`metric`, `at`) moves the underline the same way as a tap.

## Acceptance criteria

- AC 1: Each of the nine sites renders through `PressFeedback` with its role, label, `testID`, style and
  `onPress` behaviour unchanged.
- AC 2: The nine score-map targets and the three metric tabs do not render through `PressFeedback`.
- AC 3: At progress 0 the current polygon and all eight nodes sit at (180, 180); at 0.5 halfway to their
  final points; at 1 on today's points. At 0, rings, previous polygon, labels and scores are unchanged.
- AC 4: Before the block is seen no `DrawnFill` mounts and no bar draw starts; bars show today's `width`.
  Once seen, a non-zero bar has `scaleX` equal to its progress and that `width`. A `0%` bar starts no draw;
  when its value arrives, one draw starts. Rerendering non-zero, null, non-zero starts one draw per bar in
  total.
- AC 5: The metric chart's reveal width is the progress as a percentage. The no-sleep view has no reveal.
- AC 6: One mount starts one draw per surface. Picking a score-map area, new values on non-zero bars,
  bars going non-zero, null, non-zero, scrolling away and back, switching metric tabs and a new `metric`/`at` request start no
  further draw.
- AC 7: Before any layout event no underline renders and only the selected tab has an accent border.
  After layout events the underline has the selected tab's `x`, `width`, bottom minus 2 and accent colour,
  every tab border is transparent, and it follows both a tab press and a `metric`/`at` request.
- AC 8: No haptic is called by pressing a score-map area or a metric tab.
- AC 9: Existing tests under `src/features/today` and `src/features/activity` pass with no assertion
  edited or removed, and no existing test file changes. The new tests have no skips and pass under
  `TZ=UTC` and `TZ=Pacific/Auckland`.
- AC 10: On one mounted `TodayView`, ready, offline, ready: with progress held at 0, the returned map
  (polygon and nodes) is final, and so is every bar drawn before, once the block is seen again (`scaleX` 1).
  A new `TodayView` mount draws again. A bar not drawn before the swap still draws when seen.
- AC 11: The block is seen when `offset + height > top`: from the two layout events alone in either order
  (tall screen), or after a scroll that crosses it. A viewport ending at or above the top, or one layout
  event alone, does not. After that `onScroll` is unset and no later event clears it.

## Declared limits (owner checks on the phone, Android)

Jest and the renders cannot show motion. Check: the underline sits on the selected tab on first open and
after a Today tile; the score map, bars and chart draw once without a flash of the final state; reduced
motion shows final states at once; the Today bars draw when scrolled to, also on first launch, and without
a scroll on a screen tall enough to show them. The draw starts when the block's top edge enters, with the
bars a little below it, so a very slow scroll may miss part of it (accepted). Jest fires layout and scroll
events by hand, so real Android event order is a phone check. If Activity loses health access and gets it back,
`MetricSection` is a new mount and its chart draws again (accepted). Jest asserts animated values as they
are at mount. The `today` and `activity` visual flows already end in `waitForAnimationToEnd`.

## Implementation

Production paths are under `src/features/`. Write each test first and see it fail. No ninth production
file; if one seems needed, stop and raise a split question. Comments: one terse line plus `(u4 spec)`.

Test technique, in the two new files (real Reanimated under u1's setup; no existing test file changes):

- Opt in with `setMotionReduced(false)` before render.
- Mock `@/shared/motion/draw-in`: `useDrawIn` returns `{ get: () => mockProgress }` and counts instances
  with a `useState` initializer (AC 4, AC 6). Reanimated puts mount-time animated values on the host props,
  so each progress value is asserted on a fresh mount.
- Mock `@/shared/motion/press-feedback` as a `Pressable` that adds `accessibilityHint="press-feedback"`;
  mock `sliding-underline` as a `View` with `testID="underline"` and its props;
  `jest.mock('@/shared/motion/haptics')`.

| # | File | Change | Command |
|---|---|---|---|
| 1 | new `today/components/__tests__/today-motion.test.tsx` | Render `TodayView` with a literal ready model over `FIXTURE`; mock `expo-router` and safe-area as `today-screen.test.tsx` does. AC 1 (the six Today sites, with all three tiles and both movers), AC 2 targets, AC 3 (progress 0, 0.5, 1), AC 4 (no `DrawnFill` before seen; then rerenders from all-null activity, and non-zero, null, non-zero), AC 6, AC 8 area press, AC 10 (`rerender` ready, offline, ready), AC 11. Fire `layout` on `today-scroll` and `today-activity`, and `scroll` on `today-scroll`. | `CI=1 npx jest src/features/today` (red) |
| 2 | `today/components/score-map.tsx` | Import `Animated`, `useAnimatedProps` from `react-native-reanimated`, `useDrawIn`. Add `createDrawMemory`, `useAlreadyDrawn`, a `memory` prop, `AnimatedPath`, `AnimatedCircle` and two small components (shape, node); replace the current `Polygon` and the node `Circle`, keeping keys and all other props. Targets untouched. | |
| 3 | `today/components/today-activity.tsx` | `PressFeedback` at three sites; add `memory` and `seen` props, the `Stat` latch and `DrawnFill`; `fill` style gains `transformOrigin: 'left'`; drop the `Pressable` import. | |
| 4 | `today/components/today-screen.tsx` | Create the memory in `TodayView`, pass it down. Add `seen`, its ref, the two `testID`s, the three handlers and the wrapper `View` in `TodayReady`. `PressFeedback` for Open and `Mover`; remove the style function's `pressed` branch, `styles.pressed` and the `Pressable` import. | |
| 5 | `today/components/today-header.tsx` | `PressFeedback` for Profile; keep its Q3 comment. | `CI=1 npx jest src/features/today && npx tsc --noEmit` (green) |
| 6 | new `activity/components/__tests__/activity-motion.test.tsx` | Render `MetricSection` with a literal `ActivityView`, `SessionList` and `SleepNoData` directly; `ActivityScreen` for the source line with `use-activity` mocked to an `error` state, inside `HealthRepositoryProvider` with `FakeSource`, `expo-router` and safe-area mocked. Fire `layout` on each tab. AC 1 (three Activity controls), AC 2 tabs, AC 5, AC 6, AC 7, AC 8 tab press. | `CI=1 npx jest src/features/activity` (red) |
| 7 | `activity/components/metric-chart.tsx` | Layout boxes, `SlidingUnderline`, fallback border; `useDrawIn`, `useAnimatedStyle`, reveal wrapper and its `overflow: 'hidden'` style. Tabs stay `Pressable`. | |
| 8 | `activity/components/activity-screen.tsx` | `PressFeedback` in `SourceLine`; drop the `Pressable` import. RN `Animated` for the skeleton stays. | |
| 9 | `activity/components/session-list.tsx` | `PressFeedback` for Log a session; keep its Q3 comment. | |
| 10 | `activity/components/sleep-no-data.tsx` | `PressFeedback` for Which devices work? | `CI=1 npx jest src/features/activity` (green) |
| 11 | all | Profile §5 gates 1 to 4; remove `.cache/export` after gate 4. AC 9: both zone runs, and no existing test file in the diff. Render `bash scripts/visual/render.sh today activity` and look: final state, underline under Steps. | `CI=1 TZ=UTC npx jest src/features/today src/features/activity`, the same with `TZ=Pacific/Auckland`, `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`, `npx expo export --platform android --output-dir "$WT/.cache/export"` |
