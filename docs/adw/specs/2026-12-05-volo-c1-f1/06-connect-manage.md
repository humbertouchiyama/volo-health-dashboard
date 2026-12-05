---
unit: u6
intent: volo-c1-f1
depth: D2
packaging: chain A / sub-PR 6
after: [u1]
verify: bash -c 'f=src/features/connect/components/__tests__/connect-motion.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/connect && npx tsc --noEmit'
merge: hold
---

# Connect flow and Manage: press feedback

## Problem

The Connect flow and the Manage screen hold 18 `Pressable` elements with uneven touch response (at 6a5ba94). Some dim to 0.6, some to 0.8, and some do nothing when touched: "Not now", the data-type switch rows, both ways back on Manage, the past-data row, and the disconnect sheet's confirm and Cancel. The disconnect sheet also fades in even when the system asks for reduced motion.

## Approaches

1. **Swap every `Pressable` for u1's `PressFeedback` and drop the local pressed dim (chosen).** One source of press feedback, the same everywhere, with its reduced-motion form handled in u1.
2. Swap, but keep the local pressed dims. Smaller diff, but two effects stack on some controls and not others.
3. Add a pressed dim only where none exists. No dependency on u1, but it ignores the shared seam and the intent's press feedback.

## Change

- All 18 become `PressFeedback` from `@/shared/motion/press-feedback`, with the same props:

| File (in `src/features/connect/components/`) | Controls |
|---|---|
| `connect-screen.tsx` | Continue with <source> |
| `step-header.tsx` | Not now |
| `choose-data-screen.tsx` | data-type switch rows (Android), Continue to <source> |
| `declined-screen.tsx` | Try again / Open Settings (`Filled`), Open Health Connect settings, Continue without it |
| `importing-screen.tsx` | Continue in background / Explore while it finishes |
| `done-screen.tsx` | Allow past data, See my plan |
| `manage-screen.tsx` | header back, change types, past-data row, Disconnect card button, sheet confirm, sheet Cancel, resume, Back to Activity link |

- Callers stop styling the pressed state. A `pressed || x` condition becomes `x`; a style function left with no condition becomes a plain array. Dims for disabled or pending controls stay at their current opacity. A style entry left unused is deleted.
- `DisconnectSheet` reads `useMotionReduced()` from `@/shared/motion/reduced-motion` (u1) and passes `animationType={reduced ? 'none' : 'fade'}` to its `Modal`. The sheet is always mounted by `ManageScreen`, so the value is read before the user opens it.

```tsx
const reduced = useMotionReduced(); // u6 spec AC 4
```

## Decisions

- Q1: nothing in these seven files animates on first view; the connect intro rings (`intro-rings.tsx`, not touched) stay static. The import bars and the drawn switch knob keep jumping to their new value.
- Q2: not applicable, no first-view animation here.
- Q3: none of these 18 controls is inert, so nothing extra applies.
- Q4: no haptics in this unit; the data-type switches stay silent.
- Out of scope: the Manage error state's "Try again" lives in `MessageBlock` (`src/shared/ui/load-states.tsx`, u5). Non-tappable rows (iOS data types, Manage type rows, import rows, done tiles) get no feedback. The sheet scrim is a plain `View` and stays one.
- Dependency on u1: `PressFeedback` shows the feedback itself (non-moving opacity under reduced motion) and adds none while `disabled`. It composes with the caller's resolved resting opacity (feedback multiplies it) and keeps caller transforms, including while disabled and after release. It honours a caller `style` (array or function) and adds no wrapper that changes layout. u6 does not re-implement any of this.

## Acceptance criteria

- AC 1: Every button, switch and link the seven files render is a `PressFeedback`; none of the seven files names `Pressable`.
- AC 2: No caller style in these files differs between `pressed: true` and `pressed: false`.
- AC 3: Disabled and pending controls stay dimmed and inactive as today (Continue with nothing selected or while requesting: 0.6; Allow past data on Done while requesting: 0.6; Manage past-data row, sheet confirm and resume while pending: 0.8). The value is the rendered node's effective opacity through the real `PressFeedback`, after the press is released.
- AC 4: The disconnect `Modal` has `animationType` `"none"` when `useMotionReduced()` is true and `"fade"` when it is false.
- AC 5: Labels, roles, accessibility states, handlers, navigation and resting layout are unchanged. The existing tests under `src/features/connect` pass unedited.
- AC 6: `connect-motion.test.tsx` covers AC 1 to AC 4, with no skips and no time-zone or date dependence.

## Tests

New `src/features/connect/components/__tests__/connect-motion.test.tsx`.

- Mock `@/shared/motion/press-feedback` with a spy around the real component: its `PressFeedback` renders `jest.requireActual(...).PressFeedback` with the caller's props, sets `testID` to `press:<accessibilityLabel>` and records the `style` it received. Build it with `createElement` and `jest.requireActual` inside the factory. No stand-in `Pressable`.
- Mock `@/shared/motion/reduced-motion` at file level (this overrides u1's Jest setup, which defaults to `true`): `useMotionReduced` returns a `mockReduced` variable, reset to `true` in `beforeEach`.
- Take the router, safe-area and provider setup from `manage-screen.test.tsx` and `done-screen.test.tsx`. Await on screen state (`findByRole`, `waitFor`), not on fixed delays.
- One table-driven case per state. In each, assert the expected labels are present, that every node from `queryAllByRole` for `button`, `switch` and `link` has a `press:` testID (AC 1), and that every recorded function style flattens equal for both pressed values (AC 2).

| State | Setup | Labels that must be there |
|---|---|---|
| intro | `ConnectScreen` | Not now, Continue with Health Connect |
| choose | `step: 'choose'` | Not now, the six `CONNECT_TYPES` labels, Continue to Health Connect |
| declined, Android | `step: 'declined'` | Not now, Try again, Open Health Connect settings, Continue without it |
| declined, iOS | `step: 'declined'`, `platform: 'ios'` | Not now, Open Settings, Continue without it |
| importing | `ImportingScreen` | Not now, Continue in background |
| done | `DoneScreen`, past data `offered` | Allow past data, See my plan |
| manage connected | `ManageScreen`, past data `offered` | Back to Activity, Change data types in Health Connect, Allow past data, Disconnect |
| manage sheet | after pressing Disconnect, scoped to `disconnect-sheet` | Disconnect, Cancel |
| manage stopped | stopped `FakeSource` | Back to Activity (two), Reconnect Health Connect |

- AC 3: one case per row below. Fire `pressIn`, `press`, `pressOut` on the control that starts the wait, then `await waitFor` until the node has `disabled` state and `toHaveAnimatedStyle({ opacity })`. The never-settling call is a `FakeSource` override returning `new Promise(() => {})`.

| Disabled control | Setup | Opacity |
|---|---|---|
| Continue to Health Connect | `step: 'choose'`, all six switches off (no press on Continue) | 0.6 |
| Continue to Health Connect | `step: 'choose'`, never-settling `requestAccess` | 0.6 |
| Done: Allow past data | past data `offered`, never-settling `requestPastData` | 0.6 |
| Manage: Allow past data | past data `offered`, never-settling `requestPastData` | 0.8 |
| Manage: Start reading again | iOS (Android resume only navigates), stopped `FakeSource`, never-settling `requestAccess` | 0.8 |
| Sheet confirm (Disconnect) | sheet open, never-settling `disconnect` | 0.8 |

- AC 4: render `DisconnectSheet` visible, once per `mockReduced` value, and read `animationType` from `disconnect-modal`.

## Verification and hazards

The `verify:` command above, then repo profile build §5 gates 1 to 4.

**Partial gate:** Jest sees which component renders and what props it gets, not the real touch response. The feel of each control on a device, with reduced motion on and off, and the sheet appearing without a fade, remain unseen: owner's device check. Static renders do not show press or animation.

## Implementation

Run from the unit worktree root, after u1 is in the chain branch. `C` below is `src/features/connect/components`.

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | `src/shared/motion/` (read only) | Confirm the `PressFeedback` and `useMotionReduced` exports and the u1 behaviour listed under Decisions. A mismatch is reported, not patched here. | `grep -rnE "export .*(PressFeedback\|useMotionReduced)" src/shared/motion` finds both |
| 2 | `C/__tests__/connect-motion.test.tsx` (new) | Write the tests above, before the production edits. | `CI=1 npx jest C/__tests__/connect-motion.test.tsx` fails on AC 1 and the reduced case of AC 4 |
| 3 | `C/connect-screen.tsx` | Swap the intro button; plain style array; delete `styles.dim`; drop the `Pressable` import. | step 8 |
| 4 | `C/step-header.tsx`, `C/importing-screen.tsx` | Swap one control each; importing: plain style array, delete `styles.dim`. | step 8 |
| 5 | `C/choose-data-screen.tsx`, `C/done-screen.tsx` | Swap two controls each. Conditions become `disabled && styles.dim` and `requesting && styles.dim`; "See my plan" gets a plain array; `styles.dim` stays in both. | step 8 |
| 6 | `C/declined-screen.tsx` | Swap three controls (`Filled`, outlined, link); plain style arrays; delete `styles.dim`. | step 8 |
| 7 | `C/manage-screen.tsx` | Swap eight controls. Change types and Disconnect card button: plain arrays. Resume: `resume.pending && styles.pressed`. Past-data row and confirm keep their pending dim. Import `useMotionReduced`, call it in `DisconnectSheet`, set `animationType`. Keep `styles.pressed`. | step 8 |
| 8 | all of the above | Check the swap is complete and nothing regressed. | `grep -nw Pressable src/features/connect/components/*.tsx` prints nothing; the `verify:` command exits 0 |
| 9 | whole worktree | Remaining gates. | `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"`, then delete `.cache/export` |
