---
unit: u3
intent: volo-c1-f1
depth: D2
packaging: chain A / sub-PR 3
after: [u1]
verify: bash -c 'for f in src/shared/ui/__tests__/tab-bar-motion.test.tsx src/features/scores/components/__tests__/scores-motion.test.tsx src/features/bio-age/components/__tests__/bio-age-motion.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/shared/ui src/features/scores src/features/bio-age src/features/today/components/__tests__/navigation-router.test.tsx && npx tsc --noEmit'
merge: hold
---

# u3: Bottom tabs, Scores and VOLO Age: tab haptic, sliding underlines, first view, press feedback

## Problem

- Bottom tab taps give no haptic. The tab marker (`tab-bar.tsx`, `styles.marker`) and the Scores mode underline (`ModeTab`, `borderBottomColor`) jump to the new choice.
- Scores and VOLO Age appear fully drawn: no count-up, no draw-in.
- Press feedback is a flat `opacity: 0.7` on rows and the lever, and nothing on Share and Back.

## Approved answers

- Q1: Scores rows, and the VOLO Age number and charts, animate on first view.
- Q2: first view means once per screen mount.
- Q3: buttons that do nothing (here: Share scores) get press feedback.
- Q4: the bottom tab bar vibrates. Segmented controls (the Scores mode tabs) stay silent.

## What u3 relies on from u1 (shared seam)

Named exports `PressFeedback`, `SlidingUnderline`, `CountUp`, `useDrawIn`, `haptics`, each from its seam file in `src/shared/motion/`. Reduced motion is handled inside them; u3 adds no motion that bypasses them.

| Primitive | Assumed behaviour |
|---|---|
| `PressFeedback` | one box: `style`, `testID`, accessibility props and `onPress` land on it as on `Pressable`; its feedback composes with a caller's resting `opacity` and `transform` |
| `SlidingUnderline` | 2 dp high at `left: x`, `top: y`; appears in place on mount, slides only on a later change |
| `useDrawIn` | the shared value is read with `.get()` (React Compiler) |
| `CountUp` | counts from 0 on mount; final value at once under reduced motion; a later `value` shows at once. u3 still swaps to `Text` after a mode switch, which also covers a switch mid-count |

If u1's merged code differs, adapt inside u3's files. A need to change `src/shared/motion/` is reported, not made here.

## Approaches

- Draw-in by animating `left`/`width` in percent, or SVG props: rewrites the static geometry that tests read, runs layout every frame, and needs animated SVG clipping.
- **Chosen:** keep final geometry as it is and animate only on top of it: `scaleX` and `opacity` on the track views, and a surface-coloured cover that wipes off each SVG chart. At progress 1 the screen equals today's.
- Fade the whole screen in: simplest, but nothing "draws".

## The change

### Bottom tab bar (`tab-bar.tsx`)

- Every press of a bar item calls `haptics.tab()` once, then the existing `onPress`. This includes the selected tab. It lives in `Bar`, so `TabBar` and `StackTabBar` both get it. `StackTabBar({ current }: { current: 'labs' })` keeps its signature (u5's `LabsFocusScreen` renders it).
- The per-item `marker` view goes. `Bar` renders one `SlidingUnderline` with `y={0}`, `x` and `width` of the selected item, `color={colors.accent}`.
- Items stay plain `Pressable` (no press feedback on tabs).
- A pushed route's `StackTabBar` is a new mount: its marker appears under Labs without sliding.

### Underline measuring (both bars)

Each tab stores its box from `onLayout`; the underline is derived at render from the selected key. Nothing acts once from `onLayout`, so any event order on Android, and a later re-layout, ends right. No underline until the selected tab is measured.

```tsx
const [boxes, setBoxes] = useState<Record<string, LayoutRectangle>>({});
const measure = (key: string) => (e: LayoutChangeEvent) => {
  const box = e.nativeEvent.layout;
  setBoxes((all) => (all[key]?.x === box.x && all[key]?.width === box.width ? all : { ...all, [key]: box }));
};
```

### Scores (`scores-screen.tsx`)

- Mode tabs keep `borderBottomWidth: 2`, always transparent, so layout does not move. One `SlidingUnderline` in the tablist: `x={box.x}`, `y={box.y + box.height - 2}`, `width={box.width}`, `color={colors.accent}`. The compare in `measure` also covers `y` and `height` here. No haptic, no press feedback.
- Share and every area row become `PressFeedback`. The row's `pressed` style is deleted, so feedback is not doubled.
- Draw-in, per `AreaRow` (`useDrawIn()`; rows mount only when data is ready and are not remounted by a mode switch): the span grows by `scaleX` from its `from` end (`transformOrigin` `left` when `to >= from`, else `right`); dot and potential ring fade in by `opacity`. Their `left`/`width` styles are unchanged.
- Count-up: the score value is `<CountUp value={area.score} format={whole}>` with `whole = (v: number) => String(Math.round(v))`, same text style. It is used only until the first mode switch: after that, in both modes, the value is a plain `Text`. So a switch never counts from a score to an age, and returning does not replay (Q2). Deltas, ticks and labels are static.

### VOLO Age (`bio-age-screen.tsx`, `age-charts.tsx`)

- Back, every area row and the lever become `PressFeedback`; the `pressed` style is deleted.
- Hero number: `CountUp` with `value={years}`, one-decimal format, `testID="bio-age-years"`. So that "biological years" does not shift while digit count and width change, a hidden copy of the final text sizes the box and the counter lies over it:

```tsx
<View style={styles.yearsBox}>
  <Text aria-hidden style={[styles.years, styles.sizer]}>{oneDecimal(years)}</Text>
  <CountUp testID="bio-age-years" value={years} format={oneDecimal} numberOfLines={1} style={[styles.years, styles.counter, { color: colors.fg }]} />
</View>
```

`yearsBox` takes over the `marginLeft: 1.5, marginRight: -1.5` of `years`; `sizer` is `opacity: 0`; `counter` is `position: 'absolute', top: 0, left: 0, right: -24` (room for wider digits mid-count).

- `AgeRuler` and `PaceChart`: each calls `useDrawIn()` and lays a `Wipe` over its `Svg`, revealing it left to right. SVG nodes and labels are unchanged.

```tsx
// A surface-coloured cover that shrinks to the right as the chart draws in (u3 spec).
function Wipe({ progress, testID }: { progress: SharedValue<number>; testID: string }) {
  const colors = useColors();
  const shrink = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 - progress.get() }] }));
  return <Animated.View testID={testID} aria-hidden style={[styles.wipe, { backgroundColor: colors.surface }, shrink]} />;
}
// wipe: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, transformOrigin: 'right', pointerEvents: 'none' }
```

- `AreaTrack`: calls `useDrawIn()`; the span grows from the "you" tick (`left` origin when `bioAge > age`, else `right`); the dot fades in. Testids `area-track-span`, `area-track-dot`. Pace change figures are static.
- Pace is conditional as today; no chart, no wipe.

## Acceptance criteria

- AC 1: Pressing any item of `TabBar` or `StackTabBar`, selected or not, calls `haptics.tab()` exactly once; navigation behaves as before. `haptics.marker()` is never called by u3's files.
- AC 2: Once the selected tab is measured, the bottom bar draws exactly one underline with that tab's `x` and `width` and `y` 0, whatever order the layout events arrive in; a new selection or a new layout moves the same underline.
- AC 3: The Scores mode tabs draw exactly one underline at the selected tab's `x`, `width` and bottom 2 dp; switching mode moves it and calls no haptic.
- AC 4: Share scores, the eight Scores rows, VOLO Age Back, its eight area rows and the lever are `PressFeedback`. Bottom tabs and mode tabs are not.
- AC 5: Scores draw-in, with motion: when data arrives, however long loading took, each span has `scaleX` 0 and each dot and ring `opacity` 0; 800 ms later they are 1. In both modes each span's `transformOrigin` is `left` when `to >= from`, else `right` (`from`, `to` as `scoreRow` and `ageRow` return them). After a finished draw-in, switching mode leaves them at 1 with no restart.
- AC 6: With motion, the eight score values read `0` when data arrives and the whole-number scores 800 ms later. After switching to VOLO Age and back, they read the final scores at once and nothing counts.
- AC 7: Row accessibility labels hold the final values from the first frame, unchanged from today (screen readers and the smoke walker read these).
- AC 8: With motion, the number under `bio-age-years` reads `0.0` when data arrives and the latest `bioAge` to one decimal 800 ms later; its accessibility label holds the final value throughout; a hidden final-value copy sizes it.
- AC 9: With motion, ruler and pace chart covers have `scaleX` 1 when data arrives and 0 after 800 ms. Area track spans go from `scaleX` 0 to 1 with `transformOrigin` `left` when `bioAge > age`, else `right`; track dots go from `opacity` 0 to 1.
- AC 10: Every existing test passes with its assertions unchanged. The new tests have no skips and no time-zone dependence.

Declared limits: Jest cannot see real motion, haptics, frame timing, Android layout order or VoiceOver. The owner checks them on a device: both underlines on first show and on change, the wipes, the hero number not shifting its neighbour, and the same screens with reduced motion on. Visual renders must be taken after the animation ends (the `scores` and `bio-age` flows already end with `waitForAnimationToEnd`); a mid-animation image is a re-render, not a defect.

## Implementation

Start from a branch holding u1. Read u1's merged `src/shared/motion/` and its tests first, and check the assumptions table. Do not touch `area-screen.tsx`, `area-charts.tsx`, `marker-panel.tsx` (u2). Write each test first and see it fail.

u1's Jest setup makes reduced motion `true` in every test. The new motion tests opt in with `setMotionReduced(false)` before render, use `jest.useFakeTimers()`, and keep `useDrawIn` and `CountUp` real:
- Start values: answer through a deferred repository, resolve it, then `await act(() => jest.advanceTimersByTimeAsync(0))`. A `findBy` query could advance the animation. End values: advance 800 ms inside `act`.
- Animated styles: `toHaveAnimatedStyle`, as u1's `press-feedback.test.tsx` and `sliding-underline.test.tsx` use it. Hidden views need `{ includeHiddenElements: true }`.
- Mocks: `jest.mock('@/shared/motion/haptics')` (automock); `sliding-underline` as a `View` with `testID="underline"` that receives the props; `press-feedback` as a `Pressable` with the same props plus `accessibilityHint="press-feedback"`.
- Fire layout with `fireEvent(tab, 'layout', { nativeEvent: { layout } })`.

| # | File | Change | Command |
|---|---|---|---|
| 1 | new `src/shared/ui/__tests__/tab-bar-motion.test.tsx` | Mock `expo-router` (`router.dismissTo`) and safe area. Render `TabBar` with a hand-built `state`, `descriptors`, `emitter`, `navigateToTab`, `insets`; rerender with another `index`. Cover AC 1 (other tab, selected tab, `StackTabBar` Today), AC 2 (no underline before layout; events out of order; re-layout), AC 4 (tabs lack the hint). | `CI=1 npx jest src/shared/ui` (red) |
| 2 | `src/shared/ui/tab-bar.tsx` | `measure` and `boxes` in `Bar`; `onLayout={measure(key)}` on items; `onPress={() => { haptics.tab(); onPress(); }}`; one `SlidingUnderline` for the focused key; delete the marker view and `styles.marker`. | same (green) |
| 3 | new `src/features/scores/components/__tests__/scores-motion.test.tsx` | Providers and `show()` as in `scores-screen.test.tsx`. AC 3 to AC 7: start and end values; hold loading 1000 ms before resolving; origins for `span-liver` (score: left; age: left) and `span-brain` (age: right); no restart across two mode switches. | `CI=1 npx jest src/features/scores/components/__tests__/scores-motion.test.tsx` (red) |
| 4 | `src/features/scores/components/scores-screen.tsx` | `switched` state set by the first real mode change; `AreaRow` takes `counts={!switched}`; `scoreRow` unchanged. `ModeTab` takes `onLayout`. Span, dot, potential become `Animated.View` with `useAnimatedStyle` reading `progress.get()`. `PressFeedback` for Share and rows; delete `styles.pressed`. | same (green) |
| 5 | new `src/features/bio-age/components/__tests__/bio-age-motion.test.tsx` | Providers and `show()` as in `bio-age-screen.test.tsx`. AC 4, AC 8, AC 9 (`ruler-wipe`, `pace-wipe`; track origins: first row Brain `right`, last row Liver `left`). | `CI=1 npx jest src/features/bio-age` (red) |
| 6 | `src/features/bio-age/components/age-charts.tsx` | Add `Wipe` and `styles.wipe`; wrap use in `AgeRuler` (`ruler-wipe`) and `PaceChart` (`pace-wipe`); animate `AreaTrack` span and dot. Geometry functions unchanged. | |
| 7 | `src/features/bio-age/components/bio-age-screen.tsx` | Hero box with `CountUp`; `oneDecimal = (v: number) => v.toFixed(1)`; `PressFeedback` for Back, `AreaRow`, `Lever`; delete `styles.pressed`. | `CI=1 npx jest src/features/bio-age` (green) |
| 8 | existing tests | Run unchanged: under u1's default reduced motion they see final values. No edit and no added mock; any failure is fixed in production code. | `CI=1 npx jest src/features/scores src/features/bio-age src/features/today/components/__tests__/navigation-router.test.tsx` |
| 9 | all | Gates of profile §5, 1 to 4; remove `.cache/export` after gate 4. Then the header's `verify`. Gate 3 also covers u5's `StackTabBar` consumer in `src/features/labs`. | `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`, `npx expo export --platform android --output-dir "$WT/.cache/export"` |
