---
unit: u1
intent: volo-v3-fixes
depth: D2
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'f=src/shared/labs/__tests__/saved-copy.test.ts; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/shared/labs src/features/labs src/features/activity && npx tsc --noEmit'
merge: hold
---

Approved owner questions: none.

# u1: shared "saved copy" label; Labs and Activity tests that can fail (M2 producer, M4, M5, L5)

## Problem

- M2 (producer): only Labs can say that a saved report is on screen. u2 and u3 need the same wording, and a feature cannot import another feature.
- M4: no test fails if a failed labs refetch blanks Labs, or drops Activity's plan targets.
- M5: Activity charts are counted, not checked against data. On Labs, nothing checks where the range mark sits after picking an older draw, and "ALT first" cannot tell "first out of range" from "first marker".
- L5 (Activity): the plan row label assertions stop before the active-day count.

## Root cause and evidence (re-checked at 6a5ba94)

| Finding | Evidence |
|---|---|
| M2 | `savedCopyLabel` is private: `src/features/labs/hooks/use-labs.ts:101`, used at `:136` |
| M4 Labs | `use-labs.ts:120` keeps data on error; no test in `labs-screen.test.tsx` or `labs-focus.test.tsx` rejects after a successful read |
| M4 Activity | `use-activity.ts:267` reads `labs.data?.targets`; "a failed refetch keeps what is on screen" (`activity-screen.test.tsx:641`) rejects only the week read |
| M5 Activity | `activity-screen.test.tsx:423,436-437,452` count shapes; nothing reads `metric-chart.tsx:95` (label), `:118-120` (step bars), `:134` (heart scale), `:198` (sleep rows) |
| M5 Labs | mark: `use-labs.ts:64` to `marker-row.tsx:47`, no testID, never read. Default row: `use-labs.ts:129`; ALT is both `markers[0]` and the first out-of-range marker in the fixture |
| L5 | the regexes at `activity-screen.test.tsx:413-417` end before `N active days` (`week-plan.tsx:52`) |

The production behaviour behind M4, M5 and L5 is correct today. The gap is in the tests, so the new tests pass on unchanged code and are proven by mutation (AC 11).

## Change

1. New `src/shared/labs/saved-copy.ts`. **This exact signature is consumed by u2 and u3:**

   ```ts
   export function savedCopyLabel(snapshot: LabsSnapshot, today: LocalDate): string | undefined
   ```

   - Import path `@/shared/labs/saved-copy`; named export. `LabsSnapshot` and `LocalDate` come from `./types`.
   - The body moves unchanged from `use-labs.ts:101-106`.
   - `today` is the device's local date, `toLocalDate(new Date())`. A hook that computes it during render needs `'use no memo'`, as `useLabs` has.
2. `use-labs.ts` imports it and drops the private copy and the imports that become unused.
3. `marker-row.tsx`: add `testID="labs-mark"` to the range mark `View`. Nothing else.
4. Tests as in the ACs. No other production change, no new dependency. No visible change in the app.

## Acceptance criteria

New tests carry the prefix `v3f u1 AC n` in their names. Existing tests are not removed or weakened.

- **AC 1** `savedCopyLabel` has the signature above. `saved-copy.test.ts` is written first, fails because the module is missing, then passes. With `today = '2026-12-03'` and `savedAt` built from local parts:

  | snapshot | savedAt | result |
  |---|---|---|
  | network | 3 Dec 07:40 | `undefined` |
  | cache, offline | 3 Dec 07:40 | `Offline · showing what was saved at 7:40 AM` |
  | cache, server | 3 Dec 07:40 | `Couldn't update · showing what was saved at 7:40 AM` |
  | cache, offline | 3 Dec 00:00 | `Offline · showing what was saved at 12:00 AM` |
  | cache, server | 2 Dec 23:59 | `Couldn't update · showing what was saved on Dec 2` |

- **AC 2** Labs wording is unchanged: the existing `src/features/labs` tests pass unedited, and `grep -rn "showing what was saved" src --include='*.ts' --include='*.tsx' --exclude='*.test.*'` finds only `saved-copy.ts`.
- **AC 3** (M4 Labs, `labs-screen.test.tsx`) A network read succeeds, then a refetch of `LABS_QUERY_KEY` on the test's client rejects with `LabsError('server')`. **After the rejection has reached the screen** (see below), the panel line and the eight out-of-range rows are still there, `Could not load your results` is absent, and `getReport` ran twice.
- **AC 4** (M4 Activity, `activity-screen.test.tsx`) Labs answers once, then rejects; `focus()` triggers the refetch. After the rejection has reached the screen, `FOR LIVER · METABOLIC` and `of 8,000` are still shown and `Plan unavailable right now` is absent.
- **AC 5** (M5 step bars) For values `9810, 12034, 4120, 8265, 10102, 7421, 6482`, each `step-bar` has `height` close to `value / 14000 * 114` and `y + height` close to `120`.
- **AC 6** (M5 heart scale) With `y(bpm) = 120 - (bpm - 40) / 140 * 114`: each `heart-bar` has `y` close to `y(high)` and `height` close to `y(low) - y(high)`; each `resting-dot` has `cy` close to `y(resting)`; the `goal-line` has `y1` close to `y(60)`. low `53,54,52,55,54,52,53`; high `148,162,118,141,155,139,134`; resting `58,57,56,59,57,56,56`.
- **AC 7** (M5 sleep rows) The `y` of the 15 `sleep-segment`s, in order, is `9,61,87,61,35,61,87,61,35,9,61,87,35,61,9` (awake 9, rem 35, light 61, deep 87).
- **AC 8** (M5 chart labels) Each tab's chart is found by this exact accessibility label:
  - `Steps, last 7 days: F 9810, S 12034, S 4120, M 8265, T 10102, W 7421, T 6482`
  - `Heart rate, last 7 days: F resting 58, range 53 to 148; S resting 57, range 54 to 162; S resting 56, range 52 to 118; M resting 59, range 55 to 141; T resting 57, range 54 to 155; W resting 56, range 52 to 139; T resting 56, range 53 to 134`
  - `Sleep stages last night from 10:48 PM to 6:00 AM`
- **AC 9** (M5 Labs mark) Inside row ALT, `parseFloat` of the `labs-mark` `left` is close to `65` at NOV, `55` after picking AUG 2026 and `38.75` after picking FEB 2026 and then selecting the `All results` filter (ALT is in range at FEB, so the default filter does not list it).
- **AC 10** (M5 Labs default row) With the fixture markers reordered to `HbA1c, GGT, ALT, then the rest`, the screen opens with GGT expanded and ALT collapsed.
- **AC 11** (L5) The three plan row regexes in "AC 1 AC 2 AC 5 opens on Steps…" are replaced by these full labels, matched exactly:
  - `Zone 2 cardio, Easy pace, you can still talk, 95 of 150 min, 3 active days, for liver · metabolic`
  - `Strength, Any full-body session, 1 of 2 sessions, 1 active day, for longevity · metabolic`
  - `Intervals, Short hard efforts with rests, 0 of 1 session, 0 active days, for heart · lung`
- **AC 12** (mutation proof) Each mutation below, applied alone on the committed tree, makes the named test fail on its assertion (not on a syntax or type error). The PR body lists each mutation with the failing test name. A test that stays green is strengthened until it fails; if that is impossible, report it, do not fake it.

| Id | File | Temporary mutation | Must turn red |
|---|---|---|---|
| X3 | `use-labs.ts` | `if (!labs.data)` becomes `if (!labs.data \|\| labs.isError)` | AC 3 test |
| X4 | `use-activity.ts:267` | `targets: labs.isError ? null : (labs.data?.targets ?? null)` | AC 4 test |
| X5 | `metric-chart.tsx` StepsChart | `y={6}` and `height={PLOT - 6}` | AC 5 test |
| X6 | `metric-chart.tsx` HeartChart | in `y`, replace the leading `PLOT - (...) * (PLOT - 6)` with `6 + (...) * (PLOT - 6)` | AC 6 test |
| X7 | `metric-chart.tsx` SleepChart | `y={STAGES.awake.y - 5}` | AC 7 test |
| X8 | `metric-chart.tsx:95` `Chart` | `accessibilityLabel="x"` | AC 8 test |
| X9 | `use-labs.ts` `toMarker` | after `...markerSummary(marker, tests, draw),` add `bar: markerSummary(marker, tests).bar,` | AC 9 test |
| X10 | `use-labs.ts:129` | `report.markers.find(...)?.name` becomes `report.markers[0]?.name` | AC 10 test |
| X11 | `week-plan.tsx:52` | `${days} active` becomes `${row.filled.length} active` | "AC 1 AC 2 AC 5 opens on Steps…" |

**"The rejection has reached the screen" (AC 3, AC 4).** TanStack Query notifies observers on a later timer, so asserting right after the call proves nothing. First `await waitFor` until `client.getQueryState(LABS_QUERY_KEY)?.status` is `'error'`, then `await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))`, then assert. X3 and X4 confirm the wait is long enough.

## Out of scope

L2, M8, L6, L7, the end-to-end journey. Today, Scores, Area, VOLO Age and Connect belong to u2 to u4. No device or emulator: nothing here changes what is drawn.

## Implementation

Run from the worktree root after `npm ci`. Write one-line comments only.

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | `src/shared/labs/__tests__/saved-copy.test.ts` (new) | `test.each` over the AC 1 table, using `FIXTURE` for the report | `CI=1 npx jest src/shared/labs/__tests__/saved-copy.test.ts`: fails, cannot find `../saved-copy` |
| 2 | `src/shared/labs/saved-copy.ts` (new) | Move the function, export it; imports from `@/shared/health/local-date`, `@/shared/ui/format`, `./types` | same command: passes |
| 3 | `src/features/labs/hooks/use-labs.ts` | Import it, delete the private function, remove unused imports (`formatDayMonth`, `clockTime`; `LabsSnapshot` stays only if still used) | `CI=1 npx jest src/features/labs && npx tsc --noEmit`: passes with tests unedited; run the AC 2 grep |
| 4 | `marker-row.tsx`, `labs-screen.test.tsx` | Add the AC 9 test (after picking FEB 2026, press the `All results` tab before reading ALT's mark), see it fail on the missing testID, add `testID="labs-mark"` | `CI=1 npx jest src/features/labs`: passes |
| 5 | `src/features/labs/components/__tests__/labs-screen.test.tsx` | Add AC 3 (client is `clients[clients.length - 1]`; import `act`, `LABS_QUERY_KEY`) and AC 10 (`answering(network({ ...FIXTURE, markers }))`) | same: passes |
| 6 | `src/features/activity/components/__tests__/activity-screen.test.tsx` | AC 4 in `describe('reads')`; AC 5 to 8 in `describe('the screen')`, reading `screen.getAllByTestId(id).map((n) => n.props.…)` with `toBeCloseTo` and `getByLabelText`; edit the AC 11 labels | `CI=1 npx jest src/features/activity`: passes |
| 7 | all above | Gates | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir .cache/export`: all pass; then delete `.cache/export` |
| 8 | all above | Commit before any mutation | `git status --porcelain`: empty |
| 9 | X3 to X11 | One at a time: edit, run the whole test file (no `-t`), note the red test, `git restore -- <mutated file>`. Never `git stash` | `CI=1 npx jest src/features/labs/components/__tests__/labs-screen.test.tsx` (X3, X9, X10) or `CI=1 npx jest src/features/activity/components/__tests__/activity-screen.test.tsx` (the rest): named test fails. Afterwards `git status --porcelain` is empty |
| 10 | none | Run the `verify:` command from the header | passes |
