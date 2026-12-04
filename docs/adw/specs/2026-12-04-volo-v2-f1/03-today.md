```yaml
unit: u3
intent: volo-v2-f1
depth: D2
packaging: chain A / sub-PR 3
after: [u1, u2]
verify: bash -c 'TZ=America/Sao_Paulo CI=1 npx jest src/features/today src/shared/ui src/shared/visual src/features/labs && ! grep -rn "PEER AVG\|Moved since last test" src/features/today/components --include="*.tsx" --exclude-dir=__tests__ && grep -q radarFill src/features/today/components/score-map.tsx && ! grep -q accentLight src/features/today/components/score-map.tsx && npx tsc --noEmit'
merge: hold
```

# u3: Today, loading and offline (v3)

Designs, in `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`: `CHANGES.md` A4, A10, A3; `Today.dc.html` + `png/Today.png`;
`StateScores.dc.html` (`kind=loading`, `png/StateScores.png`; `kind=offline`, `png/StateOffline.png`).

## Owner answers

- **Q1:** real resting heart rate, no derived fallback. The data layer is u7's. Today keeps showing the value it gets, and `RHR —` for none; no u3 change.

## Problem

Today still draws the v2 canvas: radar scale from 120, unselected nodes at 0.55, a `PEER AVG` legend item, "Moved since
last test", an "Activity" link, `95 / 150 wk`, the old offline banner with a 32 dp Retry, and `VOLO™` in a sentence.

## Change

Edit the v2 components in place; no new file, state, dependency or route. Copying the artboard's HTML labels as RN views over
the map was rejected: the SVG labels already exist and only need new baselines.

**From earlier units (their merged code wins):**

- u1: dates `Nov 18`, intro `Thu, Dec 3 · Test of Nov 18`, times `7:40 AM`, `scoreChange` labels `+4` / `−11` / `±0`.
  An earlier-day save reads `Dec 2, 7:40 AM`; if `savedTime` does not give that after u1, u3 fixes it in `features/today/components/format.ts`.
- u2: mover reasons `ALT and triglycerides rose`, `eGFR up for the third test in a row`; coaching reason
  `It's the habit most linked to lower ALT, and your next draw is Jan 12.`; `accentLight` becomes `#6A5AE0`; new `colors.radarFill` (`#7B6CF6`) in `constants/theme.ts`.

| Area | v3 behaviour |
|---|---|
| Radar scale | `radius(score) = 18 + (score - 130) / 150 * 122`; rings 140 to 280 step 10 (200 stays the dashed average) |
| Radar nodes | unselected node and score at opacity 0.7; names stay muted (selected: foreground), scores in status color |
| Radar labels | baselines move down to the artboard's: from `labelPlace(i).y`, name `+2`, score `+23`, selected score `+25`; x unchanged |
| `AVG 200` | at 212,108 |
| Radar fill | stays `#7B6CF6` at 0.14 (`Today.dc.html:41`): `score-map.tsx` reads u2's `colors.radarFill`, no longer `accentLight` |
| Selected panel | `−11 SINCE AUG · 19TH PERCENTILE FOR AGE` (label from u1) |
| Legend | solid `NOV 18` (1.5 stroke), dashed `AUG 12`, then plain text `TAP AN AREA TO INSPECT` with no swatch, also with one test; top padding 12 |
| Movers heading | `Biggest changes since <previous test month>` (`August`), uppercased by style |
| Today block | link reads `All activity`, 44 dp tall with -12 vertical margin so the heading does not grow; Zone 2 note `95 of 150 this week`, `— of 150 this week` with no value |
| Loading | skeleton rings (140 to 260 step 20) use the same `radius` as the map |
| Offline banner | `You're offline. Showing data from 7:40 AM.` (`… from Dec 2, 7:40 AM.`) |
| Offline list | `All scores, VOLO Age and lab results` |
| Retry (`SavedBanner`) | 44 dp tall, 12 dp side padding, no `hitSlop`. Shared, so the Labs saved banner gets it too; its text is unchanged |

**Non-goals:** the "Sharpen your scores" card and the Privacy link (Part C; the avatar button and its label stay as v2); the
artboard's wedge-shaped area hit regions (v2's 72 dp targets stay); `VOLO™` in the header logo; Labs copy; any health-data code.

## Acceptance criteria

- **AC 1** `radius` gives 18 at 130, 140 at 280 and about 74.9 at 200. The rendered map ring radii are exactly `18 + (s - 130) / 150 * 122` for `s` = 140 to 280 step 10 (15 rings);
  the loading skeleton's ring radii are the same formula for `s` = 140 to 260 step 20 (7 rings; the r=34 center disc is not one).
- **AC 2** Seven area nodes and their scores have opacity 0.7, the selected one 1. The current polygon's fill is `colors.radarFill`; `score-map.tsx` no longer reads `accentLight`.
- **AC 3** The ready view shows `−11 SINCE AUG · 19TH PERCENTILE FOR AGE`, legend `NOV 18`, `AUG 12`, `TAP AN AREA TO INSPECT`, no `PEER AVG`; with one test the hint stays and `AUG 12` is gone.
- **AC 4** The mover section is headed `Biggest changes since August`, with the u2 reasons and `−11` / `+4`; no movers hides it.
- **AC 5** The link `All activity` is at least 44 dp tall, its style has `marginVertical: -12`, and it pushes `/activity`; the Zone 2 note reads `95 of 150 this week`, `0 of 150 this week`, `— of 150 this week`.
- **AC 6** Offline shows `You're offline. Showing data from 7:40 AM.`; a save on the day before the health read shows `… from Dec 2, 7:40 AM.` whatever the device date.
  Under `TZ=America/Sao_Paulo` (pinned by `verify:`), a save at local Dec 2 23:30 (already Dec 3 in UTC) read on Dec 3 shows `… from Dec 2, 11:30 PM.`
- **AC 7** Offline lists `All scores, VOLO Age and lab results`; Retry is 44 dp tall and calls `retry` once. Labs saved-banner tests still pass.
- **AC 8** States, reads and navigation are unchanged (D3 union as is); the header `verify:` exits 0.
- **AC 9** Rendered label offsets, with Liver selected: name `LONGEVITY` at `y` 22; its unselected score at `y` 43; the selected Liver score at `y` about 88.93; `AVG 200` at `x` 212, `y` 108.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | today | 0,400,780,706 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png | baseline | The radar on the new scale with names and status-colored scores around it, Liver selected in coral. |
| V2 | today | 0,1108,780,220 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png | baseline | The Liver panel reads -11 SINCE AUG, above a legend with NOV 18, AUG 12 and TAP AN AREA TO INSPECT. |
| V3 | today | 0,1340,780,188 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Today.png | baseline | Biggest changes since August, then the Liver row saying ALT and triglycerides rose with -11. |
| V4 | today-loading | 0,408,780,504 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateScores.png | baseline | Empty skeleton rings sized as in the design. |
| V5 | today-offline | 0,0,780,130 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateOffline.png | baseline | Amber banner says You're offline, showing data from 7:40 AM, with a taller Retry button. |
| V6 | today-offline | 0,130,780,1398 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateOffline.png | baseline | US date and times, three muted stats, and VOLO Age without the TM mark in the offline list. |
| G1 | today | 0,0,780,396 | base | baseline | Wordmark, LM ring, date line and welcome text did not move. |
| G2 | today | 0,1528,780,160 | base | baseline | The tab bar is unchanged. |
| G3 | today-loading | 0,0,780,320 | base | baseline | The loading header and top skeleton bars did not move. |
| G4 | today-loading | 0,1010,780,518 | base | baseline | The lower skeleton bars did not move. |

Crops measured on the 780x1688 v3 PNGs (they override profile §23 References, which points at v2). The Today block is below the first viewport: AC 5 covers it.

## Implementation

Run from the worktree root after profile §4. Expo docs: https://docs.expo.dev/versions/v58.0.0/ (`sdk/svg`). Paths below are under
`src/features/today/components/` unless they start otherwise. Test-first (superpowers:test-driven-development).

| # | Files | Exact change | Command / expected |
|---|---|---|---|
| 1 | `.maestro/visual/today.yaml` | If u1 left the old date wait, make it `"Thu, Dec 3.*\|THU, DEC 3.*"` (before the base render, or it cannot finish) | `grep -n "Dec 3" .maestro/visual/today.yaml` |
| 2 | none | Base render for G1 to G4, kept as profile §23 Guard capture says | `bash scripts/visual/render.sh today today-loading` |
| 3 | `__tests__/today-screen.test.tsx` | Update old assertions to AC 3 to 7 strings (legend, heading, link name in the AC 4 and AC 6 cases, `of 150 this week`, banner, list). Add: `radius` values and the exact `r` list of the map rings and of the skeleton rings, expected values computed in the test, not imported (AC 1); the four label positions, read from the rendered SVG text elements (AC 9); count of `"opacity":0.7` / node props in the tree (AC 2); flattened `height` / `minHeight` 44 on Retry and `All activity`, and `marginVertical` -12 on the latter; the late-evening save `new Date(2026, 11, 2, 23, 30)` (AC 6); one-test hint | `TZ=America/Sao_Paulo CI=1 npx jest src/features/today` fails |
| 4 | `score-map.tsx` | `export const radius` with the new formula; `RINGS` starts at 140 (length 15); node and score `opacity` 0.55 to 0.7; label `y` offsets per the table (block A); `AVG 200` to `x={212} y={108}`; current polygon `fill={colors.radarFill}` instead of `colors.accentLight` | AC 1, 2, 9 pass |
| 5 | `today-screen.tsx` | Remove `PEER_LINE` and the third `LegendItem`; add `<Text style={[styles.legendLabel, { color: colors.muted }]}>TAP AN AREA TO INSPECT</Text>`; heading `` {`Biggest changes since ${previousMonth}`} ``; solid legend path `strokeWidth` 1.5, dashed 1; `legend.paddingTop` 12 | AC 3, 4 pass |
| 6 | `today-activity.tsx` | Link text `All activity`; `link` style `{ minHeight: 44, justifyContent: 'center', marginVertical: -12 }`, drop `hitSlop`; Zone 2 note `` `${orDash(activity.zone2Week)} of ${goal ?? DASH} this week` `` | AC 5 passes |
| 7 | `today-states.tsx`, `format.ts` if needed | `SKELETON_RINGS` maps through `radius` from `./score-map`; banner text `` `You're offline. Showing data from ${savedTime(savedAt, date)}.` ``; drop `™` in the list line; `savedTime` per the u1 note | AC 6, 7 pass |
| 8 | `src/shared/ui/saved-banner.tsx` | `retry` style: `height: 44`, `paddingHorizontal: 12`; remove `hitSlop={6}` | `CI=1 npx jest src/features/today src/shared/ui src/features/labs` passes |
| 9 | none | Gates, profile §5 1 to 4; `grep -n radarFill src/features/today/components/score-map.tsx && ! grep -n accentLight src/features/today/components/score-map.tsx` | `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"`, then `rm -rf .cache/export` |
| 10 | style values in the files above only | Visual loop (adw-build §3.2a) for V1 to V6, G1 to G4 | `bash scripts/visual/render.sh today today-loading today-offline` |
| 11 | none | Run the header `verify:`; commit `feat: Today, loading and offline match the v3 design` | exit 0 |

Block A (offsets measured on `png/Today.png`):

```tsx
y={label.y + 2}              // area name
y={label.y + (on ? 25 : 23)} // area score, spec u3 AC 2
```
