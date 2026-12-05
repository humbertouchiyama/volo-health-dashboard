---
unit: u2
intent: volo-v3-fixes
depth: D2
packaging: chain A / sub-PR 2
after: [u1]
verify: CI=1 npx jest src/features/today src/shared/health-blocked src/features/connect/components/__tests__/launch-router.test.tsx && npx tsc --noEmit
merge: hold
---
# u2: Today keeps activity, explains unreadable health data, marks a saved report

Findings H1, M1, M2 (Today), M4 (Today), M5 (Today map), M6, L5 (Today) of the Volo v3 quality analysis.
Paths: `T/` = `src/features/today/`; test file = `T/components/__tests__/today-screen.test.tsx`. Line numbers are at `6a5ba94`.

## Problem and root cause

| Finding | What the user sees | Root cause |
|---|---|---|
| H1 | One failed re-read turns steps, Zone 2, sleep and resting heart rate into dashes; offline loses "AS OF" | `T/hooks/use-today.ts:68` discards `health.data` whenever `health.isError`. TanStack keeps the last data on a failed refetch; Activity uses it (`use-activity.ts:258,263`) |
| M1 | Denied, disconnected, Health Connect missing or a failed read: dashes with no reason | `use-today.ts:68-70` folds `permissionDenied` and every error into null values; the model has no field for why |
| M2 | A saved report served because the labs server fails looks current | `use-today.ts:72` handles only `reason === 'offline'`; `server` becomes a plain `ready` |
| M4, M5, M6, L5 | Test gaps (named per AC below) | Assertions run too early, check counts or one branch only, or never observe the behaviour |

## The change

- **H1.** Use `health.data` whether or not the last read failed. A re-read that answers `permissionDenied` replaces the data, so it still clears
  the values. The model date stays the kept read's date, also after midnight: volo-v2 spec `08-today.md` (Date/TZ, AC 12) makes the header
  date and the "earlier day" reference `HealthWeek.today`, whatever the device date. The header, values, saved time and "AS OF" then all
  speak of that day, with `gap: null`.
- **M1.** `TodayModel` gains `gap: ActivityGap | null`, with `type ActivityGap = BlockedKind | 'failed'` (`BlockedKind` from
  `@/shared/health-blocked/use-health-access`). It is a union, not booleans.

| Health query | `gap` | Line shown |
|---|---|---|
| data is `permissionDenied` (covers stopped) | `denied` | `Volo can't read your activity` |
| no data, `HealthSourceError` `notInstalled` or `updateRequired` | `notInstalled` | `Health Connect needs installing` |
| no data, `HealthSourceError` `unsupported` | `unsupported` | `Apple Health isn't available` |
| no data, any other error | `failed` | `READ_FAILED` from `@/shared/health/types` |
| data `ok` or `empty` (even after a failed re-read), or still loading | `null` | none |

  The first three strings come from a new one-line export in `src/shared/health-blocked/blocked-view.tsx`,
  `blockedTitle(kind: BlockedKind, os: string): string`, returning `copyFor(kind, os).title`. No string is copied.
  The line is a link (`testID="today-health-gap"`, min height 44, `colors.warn`) to `/activity`, which already owns connect, settings,
  Play Store and retry. It sits between the Activity block's heading and tiles, and above the stats in the offline view. Tiles are unchanged.
  While a read with no previous data is re-running, TanStack reports it as pending, so the line is briefly absent; accepted.
- **M2.** The `ready` state gains `saved?: { label: string; retry(): void }`, set only for `source: 'cache'`, `reason: 'server'`.
  `label` comes from u1's `src/shared/labs/saved-copy.ts` (the implementer reads its export name and signature from the merged u1 code),
  with today's device-local date, as Labs does. The ready view then renders `SavedBanner` (`@/shared/ui/saved-banner`) above the header.
  The banner covers the top inset itself, so the screen's `paddingTop` is 0 while it shows. Its icon is wifi-off, as on Labs.
  The offline view and its wording do not change.
  This reverses volo-v2 spec `08-today.md` ("`reason: 'server'` ... no banner", AC 11).

No design artboard covers the gap line or the banner on Today. No device or emulator runs in this unit, so neither is seen on screen.

Out of scope: Scores, Area, VOLO Age (u3); Connect (u4); L2, L6, L7, M8. Do not edit `launch-router.test.tsx`. No new dependency.

## Acceptance criteria

Behaviour (each test fails first):

- **AC 1** After a good read, a rejected re-read (once it has reached the health query state) leaves all five activity values, `ready` and `gap: null`.
- **AC 2** Same in the offline view: values and `activityReadAt` are unchanged.
- **AC 3** After a good read, a re-read answering `permissionDenied` gives all-null activity and `gap: 'denied'`.
- **AC 4** With no earlier data, `useToday` stays `ready` with null activity and the `gap` of the table, for each row; `requestAccess` is never called.
- **AC 5** The ready view and the offline view show the line for each `gap`; pressing it pushes `/activity`. With `gap: null` there is no `today-health-gap`.
- **AC 6** The saved label follows the device date, not the health read date (3 Dec from `FakeSource`). A `server` cache gives `ready` with
  `saved.label`, one `test.each` row each: device 4 Dec 12:00 with `SAVED` (3 Dec 7:40) gives `Couldn't update · showing what was saved on Dec 3`;
  device 3 Dec 00:30 with `savedAt` 2 Dec 23:59 local gives `Couldn't update · showing what was saved on Dec 2`.
  `network` has no `saved`; an `offline` cache is still `offline`.
- **AC 7** With `saved`, the view shows the label and a `Retry` button that calls `saved.retry`, keeps the score map, and drops the screen's top padding.
  Without `saved`, the top padding equals the inset and there is no `Retry`.
- **AC 8** From a saved copy, `saved.retry()` followed by a network answer removes `saved`.
- **AC 19** Offline cache, good read with the device at 3 Dec 23:00; the clock moves to 4 Dec 7:00 and the re-read on return rejects.
  `date` stays `2026-12-03`, values and `activityReadAt` are kept, `gap: null`; the rendered view shows `Thu, Dec 3 · Test of Nov 18`,
  `6,482`, `22 min`, `7:12`, `You're offline. Showing data from 7:40 AM.` and three `AS OF 6:30 PM`.

Test strengthening. Apply each mutation by hand, see the named test fail, revert. No production change is expected.

| AC | Test (new unless said) | Mutation that must turn it red |
|---|---|---|
| **AC 9** (M4) | Strengthen "retry reads labs and health again, and kept data wins over a refetch error": after retry, `waitFor` the `LABS_QUERY_KEY` query state `error` to be a `LabsError`, flush with `await act(() => new Promise((r) => setTimeout(r, 0)))`, then assert `offline` and the same report | `use-today.ts`: `if (!snapshot)` becomes `if (!snapshot \|\| labs.isError)` |
| **AC 10** (M5) | "M5 the map draws the previous and the current outline from the scores": the two closed paths with 16 numbers equal, in order, the points for `scores.at(-2)` and `scores.at(-1)`; the first is dashed | `score-map.tsx`: (a) delete the `hasPrevious` polygon; (b) in it `length - 2` becomes `length - 1` |
| **AC 11** (M5) | "M5 each tap target sits on its own spoke": for the eight area buttons, the centre from the flattened style equals `((x + 10) * scale, y * scale)`, `x, y` at radius 122, angle `-π/2 + i·π/4`, `scale = min(1, (window width - 10) / 380)` | `score-map.tsx:188`: `point(i, 122)` becomes `point(0, 122)` |
| **AC 12** (M5) | "M5 the lowest area is selected, wherever it sits": report with Brain's latest score set to 150; panel reads `Brain`, `150`; only Brain's button is selected | `today-screen.tsx:55-56`: `lowest` becomes `report.areas[report.areas.length - 1]` |
| **AC 13** (M6) | "M6 an older age": `bioAge = calendarAge + 2` (39.0) gives SVG text `+2.0 Y` filled `#FF8A73` and button `VOLO Age 39.0, 2.0 years older than your age. Open VOLO Age` | `score-map.tsx` `ageTexts`/`ageColor`, one at a time: always `'younger'`; sign always `'−'`; colour always `STATUS_COLOR.excellent` |
| **AC 14** (M6) | "M6 the same age": `bioAge = calendarAge` (37.0) gives `0.0 Y` filled `#8B8D94` and `VOLO Age 37.0, the same as your age. Open VOLO Age` | one at a time: `years === 0 ? 'the same as your age' :` removed; `: colors.muted` becomes `: STATUS_COLOR.poor` |
| **AC 15** (L5) | "L5 unmount removes the app state listener": handler set has size 1 once loaded, 0 after `await view.unmount()` | `use-today.ts:61`: delete `return () => subscription.remove();` |
| **AC 16** (L5) | "L5 retry restarts reads already in flight": saved `offline` state loaded, then both reads never resolve; `retry()` gives 2 calls each, a second `retry()` gives 3 each | one at a time: `refresh(true)` becomes `refresh(false)`; `{ cancelRefetch }` becomes `{ cancelRefetch: false }` on the labs line; the same on the health line |
| **AC 17** (L5) | "L5 a focus while labs is pending refetches no health week": labs never resolves; the same `renderHook` also mounts `useHealthWeek(50)`; after its first read, a focus leaves `getWeek` at 1 call | `use-today.ts:84`: remove `if (settled)` |

AC 17 caveat: in the app every week reader waits for labs and disabled queries are never refetched, so the guard has no user-visible
effect today. The extra observer pins the guard's own contract. The existing "starts no health read" test stays. If AC 17 stays green
under its mutation, drop the test and say so in the report; do not bend it until it fails.

- **AC 18** No existing test is deleted or loosened. "AC 9 ... keeps Today ready with no activity" gains the expected `gap` per row (AC 4);
  "AC 11 a server cache is ready" stays. `verify:`, full `CI=1 npx jest` and `npx expo lint` pass.
  `launch-router.test.tsx` renders the real Today with access denied, so the new line appears there; it must pass unedited.

## Implementation

Start from the base that contains u1. Tests first (superpowers:test-driven-development).

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | worktree | `npm ci`; read `src/shared/labs/saved-copy.ts` and its test for the signature | `CI=1 npx jest src/features/today` green |
| 2 | test file | Add helpers: `hook()` also returns `client` and takes an optional extra hook run beside `useToday`; `appState()` spies `AppState.addEventListener` and returns the handler set (as in "returning to the app refreshes labs and health"). `model()` gains `gap: null` | existing tests green |
| 3 | test file | Write AC 1, 2, 19 (19 with `jest.useFakeTimers({ now: new Date(2026, 11, 3, 23), advanceTimers: true })`): load, `getWeek.mockRejectedValue(new Error('x'))`, fire `'active'`, `waitFor` query `[...HEALTH_WEEK_KEY, 37]` status `error`, flush as in AC 9, assert | `CI=1 npx jest src/features/today` fails on null activity |
| 4 | `T/hooks/use-today.ts` | `const result = health.data;` | same command passes |
| 5 | test file | Write AC 3, 4 (add `updateRequired` and `unsupported` rows to the AC 9 `test.each`, with a `gap` column) and AC 5 (`test.each` over the four gaps, ready and offline states) | `CI=1 npx jest src/features/today` fails on `gap` and the missing line |
| 6 | `src/shared/health-blocked/blocked-view.tsx` | Export `blockedTitle` next to `copyFor`; nothing else changes | `npx tsc --noEmit` errors only for the test's `gap` |
| 7 | `T/hooks/use-today.ts` | Export `ActivityGap`; add `gap` to `TodayModel`; pure helper `activityGap(result, error)` following the table (`result` wins; then `error instanceof HealthSourceError`); pass `health.error` | hook tests of step 5 pass |
| 8 | `T/components/today-activity.tsx` | Export `HealthGapLine({ gap, onPress })`: `Pressable` link with the table's text (`gap === 'failed' ? READ_FAILED : blockedTitle(gap, Platform.OS)`); render it in `TodayActivityBlock` when `activity` has a gap (new prop `gap`), `onPress={onOpen}` | |
| 9 | `T/components/today-screen.tsx`, `today-states.tsx` | Pass `model.gap` to the block. `TodayOffline` takes `onOpenActivity` (the screen passes `openActivity`) and renders `HealthGapLine` above the stats row | `CI=1 npx jest src/features/today` passes |
| 10 | test file | Write AC 6, 8 (hook, `jest.useFakeTimers({ now: <the row's device time>, advanceTimers: true })`) and AC 7 (view; `jest.spyOn(jest.requireMock('react-native-safe-area-context'), 'useSafeAreaInsets')` returning `{ top: 47, bottom: 0, left: 0, right: 0 }`; read `paddingTop` from `testID="today-ready"`) | fails: no `saved`, no testID |
| 11 | `T/hooks/use-today.ts` | `ready` gets `saved?`; build it from u1's label when `source === 'cache' && reason === 'server'`, with `retry` | hook tests pass |
| 12 | `T/components/today-screen.tsx` | `TodayReady({ model, saved })`; outer view `testID="today-ready"`, `paddingTop: saved ? 0 : insets.top`; `{saved && <SavedBanner text={saved.label} onRetry={saved.retry} />}` first | `CI=1 npx jest src/features/today` passes |
| 13 | test file | Write AC 9 to 17. Colours: compare `fill.payload` to `0xffff8a73`, `0xff8b8d94`. Outline paths: `nodes('RNSVGPath')` whose `d` ends in `z`, numbers via `/-?\d+(\.\d+)?/g`, length 16, compared with `toBeCloseTo(_, 1)` | all pass on unmutated code |
| 14 | production, temporarily | Apply each mutation of AC 9 to 17 alone; run the file; record the red test; revert | each red; `git diff` shows no mutation left |
| 15 | all | Report the mutation results, AC 17's caveat, the spec-08 reversal and that nothing was seen on a device. Commit | header `verify:`, then `CI=1 npx jest && npx expo lint`, all exit 0 |
