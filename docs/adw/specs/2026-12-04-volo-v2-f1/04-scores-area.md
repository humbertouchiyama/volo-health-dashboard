```yaml
unit: u4
intent: volo-v2-f1
depth: D2
packaging: chain A / sub-PR 4
after: [u1, u2]
verify: bash -c 'CI=1 npx jest src/features/scores && ! grep -rni "headroom" src/features/scores --exclude-dir=__tests__ && grep -q "Share this with my doctor" src/features/scores/components/area-screen.tsx && grep -q "flexWrap" src/features/scores/components/area-screen.tsx && npx tsc --noEmit'
merge: hold
```

# Scores tab and Area detail, v3 review (A5, A6)

designs (under `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`): `ScoreMap.dc.html` + `png/ScoreMap.png`; `Area.dc.html` + `png/Area.png`; `AreaBrain` and the other `Area<Name>` boards import `Area`. Scope: `CHANGES.md` A5, A6.

## Owner answers

None of Q1 to Q7 touches this unit. The dispatcher brief does: "Share this with my doctor" shows and opens nothing beyond the system share sheet; there is no doctor feature.

## Problem

The two screens still follow the v2 boards: the Scores range starts at 140 with a dim line labelled HEADROOM; the Area chips scroll sideways and cut tabs off; Potential is unexplained; a Poor or Marginal score has no reassurance or share link; the curve has five axis labels over 130..270; the history chart uses the old scale.

## Upstream capability (producer's merged code wins)

- u1: change labels read `+4` / `−11` / `±0` (U+2212) on rows and in `−11 SINCE AUG`; dates read `NOV 18`; the month taken for `SINCE AUG` and the history labels stays a month in US order. u1 edits `area-screen.tsx` and `area-charts.tsx` for this: build on its result, do not restore the old split.
- u2: the fake API serves the v3 `scoresNote`, `ageNote` and Area advice; `accentLight` changes. These screens show API text verbatim and hold none of it. The note keeps "Liver has the most" (the drawn "Metabolic" does not match the data).

## Change

Production files: `src/features/scores/components/{scores-screen,area-screen,area-charts}.tsx`. No new package, route, state, hook field or visual scenario.

### Scores (score mode; age mode is unchanged)

- Track position is `clamp((v − 130) / 150)` for dot, ring, average tick, line and the `150`, `AVG 200`, `250` head ticks.
- The line from score to potential is `#62656E`. The legend item is `ROOM TO GAIN` with the same colour. Rename the `HEADROOM` constant and `headroomMark` style too: `verify` greps the folder's production files, ignoring case.
- The header share button stays as in v2 (no action).

### Area

- **Chips** wrap: a plain `View` with `flexDirection: 'row'`, `flexWrap: 'wrap'`, `columnGap: 18`, `paddingHorizontal: 20`, keeping role `tablist` and its label. Chip padding 14 top, 12 bottom plus the 2 px underline (47 high). Remove the horizontal `ScrollView`, the offsets map, `reveal` and its effect. Order, selection and `router.setParams` are unchanged. The bar stays outside the vertical scroll.
- **Potential line**, every status, 12 below the score block: `Potential is the score this area would reach if every out-of-range biomarker were optimal.` 13/19.5 regular, `muted`.
- **Care card**, only when status is `poor` or `marginal`, 16 below that line: padding 14, border 1 `#3A2522`, radius 8.
  - Text, 14/21 `textSoft`: `A {status} score is a signal to look closer, not a diagnosis. Most people move it within one or two tests.` (`{status}` is `poor` or `marginal`).
  - Button `Share this with my doctor`: 10 below the text, `minHeight: 44`, left aligned, text centred vertically, 14 regular `accent`, pressed opacity as the other pressables.
  - Press: `Share.share({ message })` from `react-native`, where `message` is exactly the card sentence. A rejection is swallowed; dismissing the sheet changes nothing.
- **Curve**: domain 130..280 (clamp, x mapping, both path loops). Ticks and labels `150`, `AVG 200`, `250` only. `potentialLabelX` and `youLabelX` are unchanged.
- **History scale**: `lo = min(185, min − 5)`, `hi = max(215, max + 5)`; `y` and `x` formulas unchanged.
- **History values** are drawn in `Fonts.mono` 11 (JetBrains Mono, as `Area.dc.html`), not `Fonts.regular`; colour and position unchanged.
- **Driver labels** read `{name}, {value}, lowers your score by {n} points` (or `raises your score by`), keeping the singular `1 point`.

## Acceptance criteria

- AC 1 In score mode Liver's dot sits at 34 % and its potential ring at 84 % of the track; the `150` and `250` ticks sit at 13.3 % and 80 %. Age mode positions are unchanged.
- AC 2 The score legend reads `YOUR SCORE`, `POTENTIAL`, `ROOM TO GAIN`; the span and its legend mark are `#62656E`; `headroom`, in any case, appears nowhere in production code of the feature.
- AC 3 All eight chips render in the shared order in a wrapping container with no horizontal scroll; the selected one is underlined in its status colour; pressing another calls `router.setParams` with its id.
- AC 4 The Potential sentence shows on a Poor, a Marginal, an Average, a Good and an Excellent area.
- AC 5 The care card shows for Liver (`A poor score …`) and Kidney (`A marginal score …`), and not for Metabolic, Lung or Brain.
- AC 6 Pressing `Share this with my doctor` calls `Share.share` once with `{ message: <the card sentence> }` and nothing else: no area name, score, marker or value.
- AC 7 A rejected `Share.share` leaves the screen as it was, with no unhandled rejection, and logs nothing: no `console` method is called.
- AC 8 The curve's labels are `150`, `AVG 200`, `250` (no `175`, `225`); Liver's YOU is at x 119 and POTENTIAL at 294 of 350; scores outside 130..280 clamp and produce no `NaN`.
- AC 9 `historyGeometry` puts the `200` line at the y given by the new scale (Liver: lo 176, hi 215), and stays in the viewBox for flat, one-point and out-of-domain histories.
- AC 10 Loading, error, empty, redirect and back behaviour of u9 (v2) still pass.
- AC 11 The history value labels use `Fonts.mono` at size 11.
- AC 12 A driver link is labelled `ALT, 52 U/L, lowers your score by 11 points`; a raising one reads `raises your score by`.

## Trap domains

- health data: no new read. The shared message is a fixed sentence whose only variable is the status word; nothing else leaves the app, and only after the person picks a target in the system sheet.
- logging: no `console.`; the share catch is empty apart from one terse comment.
- permissions config, storage, sync, date/TZ: untouched (u1 owns date formatting).

## Known limits

- The system share sheet, touch, and everything below the first viewport (history, actions) are not covered by a render: check on the phone.
- Chip wrapping depends on text width; on a narrower phone or a larger font it may take more rows, and no tab is cut.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | scores | 0,0,780,360 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ScoreMap.png | baseline | Scores header with NOV 18, the two tabs, and the 150, AVG 200 and 250 column ticks in their new places. |
| V2 | scores | 0,360,780,975 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ScoreMap.png | baseline | Eight rows, Liver first, with lighter grey lines from each dot to its ring and changes written with signs. |
| V3 | scores | 0,1340,780,188 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ScoreMap.png | baseline | The legend ends in ROOM TO GAIN and the explanation starts above the tab bar. |
| V4 | area | 0,108,780,192 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Area.png | baseline | Area tabs on two rows, all eight whole, Liver underlined in coral. |
| V5 | area | 0,320,780,225 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Area.png | baseline | Poor Liver, 181, potential 256 and the change since August written with a minus sign. |
| V6 | area | 0,545,780,430 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Area.png | baseline | The sentence explaining Potential, then a bordered card with the poor score note and a violet share link. |
| V7 | area | 0,995,780,375 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Area.png | baseline | Higher than 19% over the bell curve with YOU, POTENTIAL and only three axis labels. |
| V8 | area | 0,1405,780,283 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Area.png | baseline | The driving-it heading and the first driver bars, ALT and Triglycerides to the left. |
| G1 | scores | 0,1532,780,156 | base | baseline | The tab bar is unchanged, with Scores selected. |
| G2 | area | 0,0,780,106 | base | baseline | The back arrow and the SCORES label are unchanged. |

## Implementation

Test first (superpowers:test-driven-development). Run from the worktree root, on a base holding u1 and u2. Before any code edit take the base render for G1 and G2: `bash scripts/visual/render.sh scores area`, and keep the images as profile §23 Guard capture says (`base/u4/`).

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | read only: the three production files, their two tests, `src/shared/scores/score-status.ts`, `src/shared/health/local-date.ts`, `src/shared/labs/fixtures.ts` | Confirm what u1 and u2 landed: label format, month helper, note and advice text. | `CI=1 npx jest src/features/scores` passes before edits |
| 2 | `src/features/scores/components/__tests__/scores-screen.test.tsx` | AC 1: `dot-liver` ≈ `(51/150)*100`, `potential-liver` ≈ `(126/150)*100`, text `150` and `250` styles `left` ≈ `(20/150)*100` and `(120/150)*100` (parse the `%` string). AC 2: expect `ROOM TO GAIN`; add `testID="span-<id>"` assertion for `#62656E` on Liver; age mode has no `ROOM TO GAIN`. | `CI=1 npx jest src/features/scores/components/__tests__/scores-screen` fails on AC 1, 2 |
| 3 | `src/features/scores/components/scores-screen.tsx` | `scoreAt = clamp((score − 130) / 150) * 100`; rename `HEADROOM` to `ROOM = '#62656E'`; `scoreRow` `span: ROOM`; legend label `ROOM TO GAIN` with `styles.roomMark`; add the span `testID`. | same command passes |
| 4 | `src/features/scores/components/__tests__/area-screen.test.tsx` | Replace the v2 scroll-to test with AC 3 (order, selection, `setParams`, rerender with `kidney`, tablist `flexWrap: 'wrap'`); drop the `ScrollView` import. Add `test.each` for AC 4 and 5; AC 6 and 7 with `jest.spyOn(Share, 'share')` resolved, then rejected, asserting `toHaveBeenCalledWith({ message })` and the screen still showing `POOR · LIVER`; in the rejected case spy on `console.log`, `info`, `warn`, `error` and `debug` and expect no call. AC 8: `curveGeometry(181, 256)` gives `youX` ≈ 119, `potX` ≈ 294; `curveGeometry(320, 400)` gives `youX` 350; no `"175"` or `"225"` in the tree. AC 9: `historyGeometry([204,198,192,181]).avgY` ≈ `76 − (24/39)*58`. AC 11: assert the `204` history value node carries `Fonts.mono` and size 11. AC 12: update the two driver link names in the navigation test. Keep u1's label strings. | `CI=1 npx jest src/features/scores/components/__tests__/area-screen` fails on the new cases |
| 5 | `src/features/scores/components/area-charts.tsx` | `X = v => ((min(280, max(130, v)) − 130) / 150) * 350`; clamp `s` to 280; line loop `v <= 280`; `TICKS = [150, 200, 250]`; `lo = min(185, ...scores.map(s => s − 5))`, `hi = max(215, ...scores.map(s => s + 5))`; geometry comment cites `spec u4`; history value `SvgText` takes `fontFamily={Fonts.mono}`; `DriverBars` label reads `lowers your score by` / `raises your score by`. | geometry tests pass |
| 6 | `src/features/scores/components/area-screen.tsx` | `AreaChips`: wrapping `View` per Change, delete scroll code and now-unused imports (`useCallback`, `useEffect`, `useRef`, `ScrollViewInstance`). In `AreaDetail`, after the summary: the Potential `Text`, then `{(area.status === 'poor' \|\| area.status === 'marginal') && <CareCard status={area.status} />}`; `CareCard` is local to the file and builds the sentence once for both the `Text` and `Share.share({ message }).catch(() => {})`. Styles per Change, card border as a local colour constant citing `Area.dc.html`. | `CI=1 npx jest src/features/scores` passes |
| 7 | all | Renders and compare (§3.2a), at most §23 Max rounds. | `bash scripts/visual/render.sh scores area` |
| 8 | all | Gates. | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir "$PWD/.cache/export" && rm -rf "$PWD/.cache/export"` |
| 9 | all | Run the header `verify:` (exit 0), then commit `feat(scores): v3 review touch-ups (u4)`. | `git status` clean |
