---
unit: u3
intent: volo-v3-fixes
depth: D2
packaging: chain A / sub-PR 3
after: [u1]
verify: CI=1 npx jest src/features/scores src/features/bio-age && npx tsc --noEmit
merge: hold
---

# Scores, Area and VOLO Age mark a saved report; zero difference reads neutral

Approved owner questions: none.

Findings M2, L1, M4 (Scores, VOLO Age) and M5 (Scores, Area, VOLO Age) of the Volo v3 quality analysis. Paths below are under `src/features/` unless they start with `src/` or `docs/`.

## Problem

- **M2.** When the labs server fails or the device is offline, Scores, Area and VOLO Age show the cached report as if it were current.
- **L1.** An area equal to your age reads "YOUNGER" in blue on Scores. VOLO Age colours the same case as younger.
- **M4.** No test protects the report on screen when a later labs read rejects.
- **M5.** Charts are counted or read by label, not checked against data.

## Root cause (checked at `6a5ba94`)

| Finding | Evidence |
|---|---|
| M2 | `scores/hooks/use-scores.ts:84-87` reads only `labs.data.report`; the `ready` state has no saved marker. Area uses the same hook. `bio-age/hooks/use-bio-age.ts:53-59` uses `select` to drop `source`, `savedAt` and `reason` before the hook sees them. |
| L1 | Two-way colour choices on a three-way value: `scores/components/scores-screen.tsx:162-167` (`older = years > 0`), `bio-age/components/bio-age-screen.tsx:149` (area rows), `bio-age/components/age-charts.tsx:35-36` (ruler, raw `bio > age`) and `:125` (area track). The scores row label (`:165`) and the hero (`bio-age-screen.tsx:78`) are already neutral. |
| M4 | Behaviour is right today (`use-scores.ts:84`, `use-bio-age.ts:61`: data wins). No test in either folder rejects a read after data arrived. |
| M5 | `scores-screen.test.tsx:88-94,118` checks dot, potential and the span colour, not age colours or span width. `bio-age-screen.test.tsx` covers markers and pace lines only by labels and pure geometry. `area-screen.test.tsx` never reads the drawn curve or history line. |

## Change

### M2: saved-copy banner

- Reuse `SavedBanner` (`src/shared/ui/saved-banner.tsx`) and u1's `savedCopyLabel(snapshot, today)` from `src/shared/labs/saved-copy.ts`. Confirm its signature in the merged u1 code. Wording stays as on Labs: "Offline · showing what was saved …" and "Couldn't update · showing what was saved …".
- `useScores` and `useBioAge`: the `ready` state gains `savedLabel: string | undefined` and `retry(): void`. Both hooks derive `today` as `toLocalDate(new Date())` during render, under a `'use no memo'` directive, as `labs/hooks/use-labs.ts:108-110` does (React Compiler is on).
- `useBioAge` drops `select`, reads the raw snapshot and calls `toBioAgeView(data.report)` after the no-data branch. `toBioAgeView` itself does not change.
- The three screens follow `labs/components/labs-screen.tsx:32-35`: banner only in `ready` with a label; Retry calls `state.retry`; the root's `paddingTop` is `0` while the banner shows, because the banner covers the top inset.
- On Area the banner is the first child of the `area-content` view, so an open marker panel hides it from screen readers with the rest of the page.

This reverses the "no banner: only Today has an offline design" decision (`docs/adw/specs/2026-12-03-volo-v2/09-scores-area.md:102`, `10-volo-age.md:73`). No artboard exists for these banners.

### L1: zero reads neutral

"Zero" means `ageDelta(bioAge, age) === 0` (rounded to a tenth) in every place below. Neutral is `colors.muted`.

- Scores age row: status word `SAME`; status, delta, dot and span use muted. No new legend entry.
- VOLO Age area row: the signed difference is muted.
- VOLO Age ruler: the VOLO marker, its label and the band use muted. Label sides stay as they are at zero today.
- VOLO Age area track: bar and dot are muted.

### testIDs (no visual change)

`bio-age-ruler-you`, `bio-age-ruler-volo` (the two marker `Line`s), `bio-age-pace-calendar`, `bio-age-pace-volo` (the two `Polyline`s), `bio-age-ruler-label` (the VOLO `SvgText`), `bio-age-ruler-band` (the `Rect`), `area-track-you`, `area-track-dot`, `area-track-span` (the bar), `area-curve` (the `Path` with `d={curve}`), `area-curve-you` (the distribution's YOU `Line`), `area-history-line` (the history `Polyline`), and `scores-root` (ready branch), `area-root`, `bio-age-root` on the screen root views.

## Acceptance criteria

- **AC 1** Scores, Area and VOLO Age with a cache snapshot, reason `offline`, show the report and a banner starting "Offline · showing what was saved". With reason `server` it starts "Couldn't update · showing what was saved". Fails first.
- **AC 2** Pressing Retry reads the report again; a network answer removes the banner. Fails first.
- **AC 3** A network snapshot shows no banner and no Retry button. Loading, error and empty states are unchanged.
- **AC 4** While the banner shows, with a non-zero safe-area inset, each screen root has `paddingTop` 0; without the banner it has the inset. Fails first.
- **AC 5** On Scores in age mode, an area whose difference rounds to zero reads `SAME` and `0.0 Y`, with status, delta, dot and span muted. Fails first.
- **AC 6** On VOLO Age, an area at your age has a muted signed difference, track bar and track dot; a VOLO Age that rounds to your age (36.96 against 37) has a muted ruler marker, VOLO label and band. Fails first.
- **AC 7** (M4) After data is shown, a rejected labs read leaves Scores and VOLO Age ready. Area is covered through `useScores`.
- **AC 8** (M5 Scores) Age mode: older and younger rows have their own colour on status, delta, dot and span, and the span runs from your age to the area's age. Score mode: the room-to-gain span runs from score to potential.
- **AC 9** (M5 VOLO Age) The ruler's two markers, the two pace lines and the area track's tick and dot sit at the positions the data gives. The ruler's VOLO marker, and the Liver (older) and Brain (younger) track bar and dot, carry the older or younger colour.
- **AC 10** (M5 Area) The curve is drawn (a fixed bell, not data), its YOU line sits at the area's score, and the history line follows the area's scores.
- **AC 11** Existing tests stay green and none is weakened, including both "a cached snapshot is ready" tests for Scores and Area and the one for VOLO Age.
- **AC 12** (date) With the device clock at 00:30 local, a copy saved at 00:10 that day reads "saved at …" and one saved at 23:50 the previous day reads "saved on …", on Scores and VOLO Age. Fails first.

## Test-strengthening proofs

These tests pass on correct code. Apply each mutation by hand, see the named test turn red, then revert. Record the result in the PR body; no gate checks it.

| # | Temporary mutation | Test that must turn red |
|---|---|---|
| P1 | `use-scores.ts`: `if (!labs.data)` becomes `if (!labs.data \|\| labs.isError)` | `u3 AC 7 a rejected refetch keeps the scores` |
| P2 | `use-bio-age.ts`: destructure `isError`; `if (!data)` becomes `if (!data \|\| isError)` | `u3 AC 7 a rejected refetch keeps the VOLO Age` |
| P3 | `scores-screen.tsx` `ageRow`: swap `AGE_COLOR.older` and `AGE_COLOR.younger` | `u3 AC 8 age rows are coloured and spanned by their difference` |
| P4 | `ageRow`: `to: ageAt(age)` | same test as P3 |
| P5 | `scoreRow`: `to: scoreAt(area.score)` (zero-width room to gain) | `u3 AC 8 the room to gain span runs from score to potential` |
| P6 | `AgeRuler`: swap `youX` and `bioX` in the `x1`/`x2` of the two marker lines | `u3 AC 9 the ruler markers sit at your age and VOLO Age` |
| P7 | `PaceChart`: swap the `points` of the calendar and VOLO polylines | `u3 AC 9 the pace lines follow their own series` |
| P8 | `AreaTrack`: swap `percent(you)` and `percent(area)` on the tick and dot | `u3 AC 9 the area track places your age and the area` |
| P9 | `DistributionCurve`: delete the `area-curve` path | `u3 AC 10 the curve is drawn` |
| P10 | `HistoryChart`: delete the history polyline | `u3 AC 10 the history line follows the scores` |
| P11 | `DistributionCurve`: `curveGeometry(potential, potential)` | `u3 AC 10 the YOU line sits at the score` |
| P12 | `AgeRuler` and `AreaTrack`: swap `AGE_COLOR.older` and `AGE_COLOR.younger` | `u3 AC 9 the ruler and track colours follow older and younger` |

## Out of scope

L2, L6, L7, M8, Today and Labs (u1, u2), new legend entries, the pace chart's colours, `.maestro/` flows. No device or emulator: nobody sees the banners or the muted colours in this run. No change to `.claude/**`, `app.json`, `package.json`, `docs/architecture.md`; no new dependency.

## Implementation

Follow superpowers:test-driven-development. Start from a base that contains u1; `src/shared/labs/saved-copy.ts` must exist. Provision with `npm ci`. Test files: `scores/components/__tests__/scores-screen.test.tsx` (S), `scores/components/__tests__/area-screen.test.tsx` (A), `bio-age/components/__tests__/bio-age-screen.test.tsx` (B).

Shared test steps. Name tests as in the proof table. Make the `show` helper in B return its `client` (S already does; add it to A's returned object). For M4, answer once with a network snapshot, then reject (`jest.fn().mockResolvedValueOnce(...).mockRejectedValue(new Error('down'))`), wait for the screen, then:

```ts
await act(() => client.refetchQueries({ queryKey: LABS_QUERY_KEY }));
await waitFor(() => expect(client.getQueryState(LABS_QUERY_KEY)?.status).toBe('error'));
// Lets the batched observer notify reach the screen.
await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
```

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | S, B | Add the two `u3 AC 7` tests (P1, P2). Assert `LOWEST FIRST` and eight rows (S), `bio-age-years` reading `34.6` (B), and no "Could not load your results". | `CI=1 npx jest src/features/scores src/features/bio-age` passes. |
| 2 | `use-scores.ts`, `use-bio-age.ts` | Apply P1, run, revert; apply P2 (on the current code: `data !== undefined && !isError`), run, revert. | Same command: the named test fails, then passes; `git diff --stat -- ':!**/__tests__/**'` is empty. |
| 3 | S, A, B | M2 tests, `test.each` over `offline`/`server`: cache snapshot with `savedAt: new Date(2026, 0, 2, 12).toISOString()` gives `/^Offline · showing what was saved on /` or `/^Couldn't update · showing what was saved on /`. AC 12 in S and B: `jest.useFakeTimers({ now: new Date(2026, 11, 3, 0, 30), advanceTimers: true })`, `savedAt` `new Date(2026, 11, 3, 0, 10)` matches `/saved at /`, `new Date(2026, 11, 2, 23, 50)` matches `/saved on /`; restore real timers after. AC 4 in S, A, B: `jest.spyOn(jest.requireMock('react-native-safe-area-context'), 'useSafeAreaInsets')` returning `{ top: 47, bottom: 0, left: 0, right: 0 }`; the root's flattened `paddingTop` is 0 on a cache snapshot and 47 on a network one; restore the spy. Retry test: second answer is `network`; press `Retry`; expect two calls and no `Retry` button. Network case: `queryByRole('button', { name: 'Retry' })` is null. In A, find the banner text `within(screen.getByTestId('area-content'))`. | Same command: banner, Retry, date and padding tests fail (text or root testID not found); the network banner case passes. |
| 4 | `use-scores.ts`, `use-bio-age.ts` | Add `savedLabel` and `retry` to `ready` as in "M2"; in `useBioAge` replace `select` and the two return lines with the no-data branch, then `toBioAgeView(data.report)` giving `empty` or `ready`. | `npx tsc --noEmit` passes. |
| 5 | `scores-screen.tsx`, `area-screen.tsx`, `bio-age-screen.tsx` | Import `SavedBanner`; read `const saved = state.status === 'ready' ? state.savedLabel : undefined`; root `paddingTop: saved ? 0 : insets.top` and the root testID; render `<SavedBanner text={saved} onRetry={state.retry} />` under a `ready` guard: above the `ScrollView` (Scores), first in `area-content` (Area), above the back bar (VOLO Age). | `CI=1 npx jest src/features/scores src/features/bio-age` passes. |
| 6 | S, B | L1 tests. S: `answering` a report with Liver `bioAge: 36.96`, open the age tab, `within(row-liver)`: `SAME` and `0.0 Y` with colour `#8B8D94`; `dot-liver` and `span-liver` background `#8B8D94`. B: same report, Liver row `0.0` colour muted and its `area-track-dot` and `area-track-span` backgrounds muted; with `aged(36.96)`, `bio-age-ruler-volo` `props.stroke.payload`, and `bio-age-ruler-label` and `bio-age-ruler-band` `props.fill.payload`, equal `processColor('#8B8D94')`. | Same command: the new tests fail (the testIDs from step 8 may be added first, with no colour change, so they fail on colour). |
| 7 | `scores-screen.tsx` | `ageRow(area, age, muted)`, with `muted` = `colors.muted` from `AreaRow`: zero picks `muted` for `color` (so delta, dot, span follow) and `SAME` for `status`; else `OLDER`/`YOUNGER` as now. | S passes. |
| 8 | `bio-age-screen.tsx`, `age-charts.tsx`, `area-charts.tsx` | `AreaRow`: `diff === 0 ? colors.muted : …`. `AgeRuler` and `AreaTrack` (add `useColors`): compute `ageDelta(...)`; zero gives `colors.muted`, positive older, negative younger; `older` in the ruler is `diff > 0`. Add the remaining testIDs listed above. | `CI=1 npx jest src/features/scores src/features/bio-age` passes. |
| 9 | S | AC 8 tests. Age mode: `row-liver` (`OLDER`, `+4.8 Y`) uses `#F5B661` on status, delta, `dot-liver`, `span-liver`; `row-brain` (`YOUNGER`, `−7.5 Y`) uses `#7FB8FF`. `span-liver` left 48, width 19.2; `span-brain` left 18, width 30 (`parseFloat`, `toBeCloseTo`). Score mode: `span-liver` left 34, width 50. | Passes. |
| 10 | B | AC 9 tests. `bio-age-ruler-you` `props.x1` close to `rulerX(37)`, `bio-age-ruler-volo` to `rulerX(34.6)`. `bio-age-pace-calendar` `props.d` is `'M16 36.1 122 30.9 228 23.2 334 18.0'`; `bio-age-pace-volo` is `'M16 46.4 122 59.3 228 64.5 334 80.0'`. In the Liver row, `area-track-you` left `56.25%`, `area-track-dot` left close to 86.25. Colours: ruler VOLO stroke is `processColor('#7FB8FF')` by default and `processColor('#F5B661')` with `aged(39)`; `area-track-span` and `area-track-dot` backgrounds are `#F5B661` in the Liver row, `#7FB8FF` in the Brain row. | Passes. |
| 11 | A | AC 10 tests for Liver. `area-curve` `props.d` equals `curveGeometry(181, 256).curve` (drawn); `area-curve-you` `props.x1` is close to 119; `area-history-line` `props.d` is `'M16 34.4 122 43.3 228 52.2 334 68.6'`. | Passes. |
| 12 | production files | Apply P1 to P12 one at a time, run the folder's tests, confirm the named test fails, revert. | `git diff` afterwards shows only the intended change. |
| 13 | all | Gates. | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir .cache/export && rm -rf .cache/export` passes. |
| 14 | the seven production files and S, A, B | Commit: `fix(scores): mark a saved report and read a zero age difference as neutral`. | `git status --short` is clean. |

Steps 1 to 2 may be committed separately as `test(scores): keep the report on a failed refetch`.
