---
unit: u5
intent: volo-c1-f1
depth: D2
packaging: chain A / sub-PR 5
after: [u1]
verify: bash -c 'for f in src/features/labs/components/__tests__/labs-motion.test.tsx src/shared/ui/__tests__/load-states-motion.test.tsx src/shared/health-blocked/__tests__/blocked-motion.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/features/labs src/shared/ui src/shared/health-blocked && npx tsc --noEmit'
merge: hold
---

# u5: Labs and shared states: press feedback, filter underline, marker haptic

## Problem

Taps in Labs and in the shared state views answer unevenly. Some pressables dim through a local `pressed` style; the Labs back button, Full report and the blocked-view source link and secondary button give nothing. The Labs filter underline is each tab's own bottom border, so it jumps. A marker row tap gives no haptic.

## Approaches (underline)

| Way | Trade-off | Pick |
|---|---|---|
| Measure each tab with `onLayout`, keep the boxes in state, feed `SlidingUnderline`; keep the static border until the selected tab is measured | Declarative, so a late or repeated layout just re-renders; never a frame without an underline | yes |
| Compute positions from fixed widths | No measuring, but breaks with font scale and late font load | no |
| Imperative one-shot move from the first `onLayout` | The volo-c1 Android failure shape (a command before mount) | no |

## Relies on u1

`PressFeedback`, `SlidingUnderline` and `haptics` are named exports of `src/shared/motion/{press-feedback,sliding-underline,haptics}` (u1 spec `01-motion-primitives.md`). This unit depends on:

- `PressFeedback` putting the caller's `style`, `nativeID`, accessibility props, `hitSlop`, `disabled` and `onPress` on one host node, with no added wrapper.
- `PressFeedback` composing with the caller's resolved resting opacity (feedback multiplies it) and keeping caller transforms, at rest, when `disabled` and after release. u1 is being amended for this; without it the disabled secondary loses its 0.8.
- `SlidingUnderline` being 2 dp tall at `left: x`, `top: y`, in place on mount, with no touches or accessibility focus.
- u1's Jest setup: Reanimated loads with no per-test setup, and reduced motion is `true` unless a test calls `setMotionReduced(false)`. No u5 test needs motion on.

Any gap goes back to u1; do not work around it here.

## Change

### Press feedback

Each of these `Pressable`s becomes `PressFeedback`. Local `pressed` function styles and their `pressed` style entries are removed, so nothing dims twice. Other props and layout styles stay.

| File | Targets |
|---|---|
| `labs-screen.tsx` | focus-view back button, Full report, Reschedule, Upload results (Q3: inert buttons too) |
| `marker-row.tsx` | row head, area chips |
| `saved-banner.tsx` | Retry |
| `load-states.tsx` | `MessageBlock` button |
| `blocked-view.tsx` | source link, secondary button (with or without `onSecondary`, Q3), `PrimaryButton` |

Not converted: the Labs filter tabs (underline instead) and the blood-draw selector (tabs; a dot timeline with no underline, so outside item 3 and unchanged).

The disabled secondary button in `blocked-view.tsx` keeps its resting 0.8 opacity; that style entry is renamed `dimmed`.

`SavedBanner` and `MessageBlock` are also drawn by Today, Activity, Manage and the score screens (`score-state-view.tsx`). Their props and layout do not change, so those screens get the feedback with no edit.

### Filter underline

The filter row moves into a `FilterTabs` component in `labs-screen.tsx`:

- Each tab's `onLayout` stores its latest `{x, y, width, height}` by filter id. Every event updates it; nothing is latched on the first one. Read `nativeEvent.layout` before calling the state setter.
- Once the selected tab has a box, render `<SlidingUnderline x={box.x} y={box.y + box.height - 2} width={box.width} color={colors.accent} />` as the last child of the tablist.
- Tabs keep `borderBottomWidth: 2` (no layout shift). The border colour is `colors.accent` only for the selected tab while it has no box; otherwise `transparent`.

### Marker haptic

Pressing a marker row head calls `haptics.marker()` and then `onToggle()`, on open and on close, in the Labs tab and the focused view (Q4). Area chips, filters, draw selector and every other button here stay silent (Q4). Opening a row from a `marker` param is not a tap and does not vibrate.

### Motion limits

- Q1: Labs mini histories stay static; no count-up or draw-in in this unit.
- Reduced motion: this unit adds no animation of its own. The u1 primitives turn the underline into a jump and press feedback into a non-moving opacity change; the haptic stays. `usePulse` already stays still under reduced motion and is not touched.
- Q2 has nothing to apply here.

### Not in scope

`tab-bar.tsx` (u3), `src/shared/motion/` (u1), `today-states.tsx`, `score-state-view.tsx`, `activity-screen.tsx`, `manage-screen.tsx`, the focus view's `contentOffset` logic, any layout or copy change.

## Acceptance criteria

- AC 1: In Labs, the focus-view back button, Full report, Reschedule, Upload results, each marker row head and each area chip render through `PressFeedback`. No filter tab or draw tab does.
- AC 2: The `SavedBanner` Retry button and the `MessageBlock` button render through `PressFeedback`, and one press calls `onRetry` / `onPress` once.
- AC 3: The blocked-view source link, secondary button (with and without `onSecondary`) and primary button render through `PressFeedback`. With the real `PressFeedback`, a disabled secondary does not call `onSecondary` and has opacity 0.8 at rest and after `pressIn` and `pressOut`.
- AC 4: Before any layout event there is no sliding underline and only the selected filter tab has an accent bottom border.
- AC 5: After both tabs report layout, there is one underline with the selected tab's `x`, `width`, `y + height - 2` and the accent colour, and both tab borders are transparent. Pressing the other filter moves it to that tab's box.
- AC 6: A repeated layout event with new numbers moves the underline to them. If only the unselected tab has reported, the selected tab keeps its static border and no underline shows.
- AC 7: Each press of a marker row head calls `haptics.marker()` once and still toggles the row, in `LabsScreen` and `LabsFocusScreen`. Mounting the focused view calls it zero times.
- AC 8: Pressing a filter tab, a draw tab, an area chip, the back button, Full report, Reschedule, Upload results, `SavedBanner` Retry, the `MessageBlock` button, or the blocked-view source link, secondary button or primary button calls no haptic.
- AC 9: All existing tests pass unedited, including the Retry 44 dp assertion in `today-screen.test.tsx` and the 38 dp chip assertion in `labs-screen.test.tsx`.
- AC 10: Date and time formatting is untouched. New tests build dates only with the local `new Date(y, m, d, h)` constructor and pass `lastData` as a date-only string or `null`.

## Device checks (owner, declared skip)

Android: the underline sits under the selected filter on first open of Labs and slides on change; also at a large font size. A marker row tap vibrates on a build that contains `ExpoHaptics`. With reduced motion on, the underline jumps.

## Implementation

Test first (superpowers:test-driven-development). Each new test file mocks `@/shared/motion/press-feedback` with a pass-through that renders the real `PressFeedback` (`jest.requireActual`) with `nativeID="press-feedback"` added: a converted target has that `nativeID`, others do not, and behaviour and style stay real. Each file also calls `jest.mock('@/shared/motion/haptics')` (automock) for AC 7 and 8. No `.skip`; dates as in AC 10.

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | `src/features/labs/components/__tests__/labs-motion.test.tsx` (new) | AC 1, 4-8. Same repository, query client, router and safe-area setup as `labs-screen.test.tsx`; render `LabsScreen`, and `LabsFocusScreen marker="hemoglobin" from="lung"`. Also mock `@/shared/motion/sliding-underline` (a `View testID="underline"` that keeps its props). Drive layout with `fireEvent(tab, 'layout', { nativeEvent: { layout } })`. | `CI=1 npx jest src/features/labs/components/__tests__/labs-motion.test.tsx`: fails |
| 2 | `src/shared/ui/__tests__/load-states-motion.test.tsx` (new) | AC 2, 8: render `MessageBlock` and `SavedBanner` alone (safe-area mock for the banner); after each press, neither haptic was called. | `CI=1 npx jest src/shared/ui/__tests__/load-states-motion.test.tsx`: fails |
| 3 | `src/shared/health-blocked/__tests__/blocked-motion.test.tsx` (new) | AC 3, 8, 10: render `BlockedView kind="noData" os="ios" lastData={null}` with all three handlers; again without `onSecondary`; again with `secondaryDisabled`, asserting `toHaveAnimatedStyle({ opacity: 0.8 })` at rest and after `pressIn` and `pressOut`. Press source, secondary and primary and assert neither haptic was called. Router and safe-area mocks as in `blocked-view.test.tsx`. | `CI=1 npx jest src/shared/health-blocked/__tests__/blocked-motion.test.tsx`: fails |
| 4 | `src/shared/ui/load-states.tsx`, `src/shared/ui/saved-banner.tsx` | Swap to `PressFeedback`; static style arrays; drop `pressed` entries and unused `Pressable` imports. | rerun row 2: passes |
| 5 | `src/shared/health-blocked/blocked-view.tsx` | Swap the three targets; `pressed` becomes `dimmed`, used only by the disabled secondary. | rerun row 3: passes |
| 6 | `src/features/labs/components/marker-row.tsx` | Swap head and chips; head `onPress={() => { haptics.marker(); onToggle(); }}`; drop `pressed`. | `npx tsc --noEmit`: clean |
| 7 | `src/features/labs/components/labs-screen.tsx` | Swap back, Full report, Reschedule, Upload results; add `FilterTabs` with the underline; drop `pressed`. | rerun row 1: passes |
| 8 | all | Run the `verify:` command, then the whole suite and lint (this unit changes components other units' screens draw; `verify` does not cover them). | `verify` passes; `CI=1 npx jest` and `npx expo lint` pass |
| 9 | all | Run the repo's build gate 4 and remove its output. | `npx expo export --platform android --output-dir .cache/export` succeeds; delete `.cache/export` |
