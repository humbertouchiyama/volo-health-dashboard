```yaml
unit: u5
intent: volo-v2-f1
depth: D2
packaging: chain A / sub-PR 5
after: [u1, u2]
verify: bash -c 'CI=1 npx jest src/features/bio-age src/features/labs && ! grep -rn "BIGGEST LEVER\|AGEING" src/features --exclude-dir=__tests__ && grep -q "OPTIMAL_BAND = .#3E7A57." src/features/labs/components/marker-row.tsx && npx tsc --noEmit'
merge: hold
```

# u5: VOLO Age and Labs

designs (`/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`): `CHANGES.md` A1, A7, A9;
`BioAge.dc.html` + `png/BioAge.png`; `Labs.dc.html` + `png/Labs.png`.

## Owner answers

None of Q1 to Q7 touches this unit. From the dispatcher brief: blood results stay mocked behind the fake API.

## Problem

The v2 screens differ from the v3 artboards: VOLO Age says `2.4 YOUNGER THAN 37`, `PACE OF AGEING` and
`BIGGEST LEVER`, and clamps the ruler's end numbers inward. Labs has no biomarker description, draws the
in-range colour as `#2F5A41`, has 26 dp area chips and sets the history labels 3 dp high.

## What this unit consumes (producers' merged code wins)

- **u1:** `formatDayMonth`, `monthShort`, `formatWeekdayDate` (`local-date.ts`), `wallTime`, `clockTime`,
  `signedChange` (`ui/format.ts`). u1 already ships, with tests, the Labs heading
  `NEXT DRAW · TUE, JAN 12 · 8:00 AM` (computed `TUE`; the artboard's `MON` is wrong for 12 Jan 2027),
  the signed changes and the US saved-copy label. This unit does not rewrite them.
- **u2:** `Marker.description` (required, validated) with the 12 texts of `Labs.dc.html`; the new
  `biggestLever` and next-draw note; the violet `accentLight` that "Reschedule" already reads.

## Change

**VOLO Age**
- Hero comparison: `2.4 YEARS YOUNGER THAN YOUR AGE`, `2.0 YEARS OLDER THAN YOUR AGE`, or
  `SAME AS YOUR AGE`; colours as today. The text column shrinks, so the line wraps beside the number.
- Pace heading `PACE OF AGING · SINCE FEB`. Card title `BIGGEST OPPORTUNITY` (text from the API).
- Ruler numbers 25 to 50 exist already. As the artboard draws them: every number centred on its tick,
  25 and 50 included, 3 dp lower. `rulerX` does not change.
- The header stays `VOLO™ AGE`, as drawn.

**Labs**
- The open row shows the marker's `description` from the report above its history chart (13/19.5,
  `textBody`, 10 dp below). Closed rows show none. No description text lives in the UI.
- Strip segments and range bars in range: `#3E7A57`. The history chart's optimal band keeps `#2F5A41` at
  0.25 opacity, as `Labs.dc.html` still draws it.
- History labels (`FEB 31`) sit 3 dp lower; the chips and rows below do not move because of it.
- Area chips: 38 dp tall with the border (artboard: 36 inside), 10 dp side padding, label centred.
- "Out of range" already renders on one line (`numberOfLines={1}`): no change; `G5` guards it.

**Verify correction:** the row's command forbade every `#2F5A41` in `src/features`, but the v3 artboard
keeps that colour on the history band. The grep for it is replaced by a check that the bar constant is
`#3E7A57`.

## Acceptance criteria

- **AC 1** VOLO Age ready shows `2.4 YEARS YOUNGER THAN YOUR AGE`; a VOLO Age of 39 reads
  `2.0 YEARS OLDER THAN YOUR AGE`, of 37 `SAME AS YOUR AGE`, in the colours used today.
- **AC 2** It shows `PACE OF AGING · SINCE FEB` and `BIGGEST OPPORTUNITY` with the API's lever text; the
  card still opens `liver`. Neither `AGEING` nor `BIGGEST LEVER` appears.
- **AC 3** The ruler's viewBox is `-4 0 358 70` and its six number texts sit at x `4, 72.4, 140.8, 209.2,
  277.6, 346` (jest); `V2` shows 25 to 50 with none clipped.
- **AC 4** ALT, open by default, shows "An enzyme released when liver cells are stressed."; opening GGT
  shows GGT's text and removes ALT's. A report with a changed description shows the changed text.
  Descriptions and values come only from the labs repository report; no device health read is added.
- **AC 5** In-range strip segments are `#3E7A57`, out ones stay `#FF8A73`; the range bar uses the same
  constant; the history band keeps `#2F5A41` (jest asserts the bar's background and the `Rect` fill).
- **AC 6** (u1 regression check) The next-draw card still reads `NEXT DRAW · TUE, JAN 12 · 8:00 AM`, with
  the report's note, also from a saved copy, identically under `TZ=America/Sao_Paulo` and
  `TZ=Pacific/Auckland`. The date part is never parsed with `new Date`.
- **AC 7** Area chips keep their labels, `link` role and navigation, and have `minHeight` 38.
- **AC 8** The `verify:` command and profile §5 gates 1 to 4 pass.

**Declared skip, owner checks on a device:** the opportunity card, the Labs footer and next-draw card
(all below the first viewport), touch on the chips, a narrower or wider phone, iOS.

## Edge and trap domains (build.md §11)

- **Health data:** descriptions and lab values come only through the labs repository; no device read.
- **Date/TZ:** `nextDraw.at` is local wall time without offset; u1's `formatWeekdayDate` and `wallTime`
  format its two parts. Never parse a date-only string with `new Date`.
- **Storage, logging, sync, permissions:** nothing new.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | bio-age | 0,130,780,180 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/BioAge.png | baseline | Large 34.6 beside biological years and a two-line 2.4 YEARS YOUNGER THAN YOUR AGE |
| V2 | bio-age | 0,330,780,140 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/BioAge.png | baseline | Age ruler with VOLO and YOU markers and whole numbers 25 to 50 centred under their ticks |
| V3 | bio-age | 0,525,780,50 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/BioAge.png | baseline | The heading reads PACE OF AGING since FEB |
| G1 | bio-age | 0,0,780,120 | base | baseline | The back button and VOLO AGE header are unchanged |
| G2 | bio-age | 0,590,780,410 | base | baseline | The two pace values and the pace chart are unchanged |
| G3 | bio-age | 0,1030,780,658 | base | baseline | The by-area rows are unchanged |
| V4 | labs | 0,360,780,100 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png | baseline | A strip with brighter green in-range segments, 8 coral at the right, and both counts |
| V5 | labs | 0,600,780,160 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png | baseline | ALT 52 with a brighter green range bar and +8 VS AUG |
| V6 | labs | 0,765,780,60 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png | baseline | One grey line says ALT is an enzyme released when liver cells are stressed |
| V7 | labs | 0,830,780,140 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png | baseline | Rising ALT chart over a faint band, labels FEB 31 to NOV 52 below it |
| V8 | labs | 0,970,780,190 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png | baseline | Two taller area chips, Liver above Metabolic, text centred |
| V9 | labs | 0,1180,780,345 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Labs.png | baseline | GGT and Triglycerides rows with green bars and signed changes, ending above the tab bar |
| G4 | labs | 0,0,780,340 | base | baseline | Title, panel line and the draw selector are unchanged |
| G5 | labs | 0,500,780,95 | base | baseline | Out of range and All results stay on one line with the first underlined |
| G6 | labs | 0,1529,780,159 | base | baseline | The tab bar is unchanged with Labs active |

## Implementation

Run from the worktree root after profile §4. API facts: https://docs.expo.dev/versions/v58.0.0/ (`sdk/svg`).
Test first (superpowers:test-driven-development). `B` = `src/features/bio-age/components`,
`L` = `src/features/labs`, `BT` / `LT` = their `components/__tests__/{bio-age,labs}-screen.test.tsx`.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | read: `L/**`, `B/**`, `src/shared/health/local-date.ts`, `src/shared/ui/format.ts`, `src/shared/labs/{types,fixtures}.ts` | Note the names u1 and u2 landed (see "What this unit consumes") | `CI=1 npx jest src/features/bio-age src/features/labs` passes |
| 2 | none | Base render for G1 to G6, before any edit (§3.2a step 0) | `bash scripts/visual/render.sh bio-age labs`, kept as §23 Guard capture says |
| 3 | `BT` | AC 1, AC 2: new strings in the AC 1, AC 2, AC 4 and AC 5 tests (the "pace is hidden" query becomes `/PACE OF AGING/`). Add the AC 3 test (block B) | `CI=1 npx jest src/features/bio-age` fails on the strings and the ruler |
| 4 | `B/bio-age-screen.tsx` | `Hero`: `compared` per block A; add `flex: 1` to `styles.heroSide`. `Pace` heading `PACE OF AGING · SINCE ${pace.sinceMonth}`; `Lever` title `BIGGEST OPPORTUNITY` | step 3 command passes |
| 5 | `B/age-charts.tsx` | `AgeRuler`: `viewBox="-4 0 358 70"`; `styles.ruler` gains `marginHorizontal: -4`; number `x={rulerX(tick)}` (drop the clamp and its comment) and `y={57}`; `testID="bio-age-ruler"` on the `Svg`, `testID="bio-age-ruler-number"` on each number | `CI=1 npx jest src/features/bio-age` passes |
| 6 | `LT` | Add AC 4, AC 5, AC 7 tests (block B). u1's next-draw expectations stay unedited | `CI=1 npx jest src/features/labs` fails |
| 7 | `L/hooks/use-labs.ts` | `MarkerView` gains `description: string`, set from `marker.description` in `toMarker`. Nothing else changes here | `npx tsc --noEmit` passes |
| 8 | `L/components/marker-row.tsx` | `OPTIMAL_BAND = '#3E7A57'`; new `const HISTORY_BAND = '#2F5A41'` for the chart `Rect`. `testID="labs-band"` on the range-bar band, `testID="labs-history-band"` on the `Rect`. First child of `styles.detail`: `<Text style={[styles.description, { color: colors.textBody }]}>{marker.description}</Text>`. `History`: wrapper `style={styles.history}`, `Svg height={68} viewBox="0 0 350 68"`, label `y={65}`. Styles per block C. Keep the chips' `hitSlop` (38 + 6 = 44) | `CI=1 npx jest src/features/labs` passes |
| 9 | none | AC 6 in both zones, AC 4 read check, gates | block D exits 0 |
| 10 | none | Visual loop (§3.2a, §23) for V1 to V9 and G1 to G6; tune only text offsets and the hero column | `bash scripts/visual/render.sh bio-age labs` |
| 11 | none | Run the header `verify:`, commit `feat(bio-age,labs): v3 VOLO Age and Labs copy, descriptions and sizes (u5)` | exit 0, `git status` clean |

**Block A**

```ts
const compared = diff === 0 ? 'SAME AS YOUR AGE' : `${Math.abs(diff).toFixed(1)} YEARS ${diff > 0 ? 'OLDER' : 'YOUNGER'} THAN YOUR AGE`;
```

**Block B** (helpers are those of `LT` and `BT`; import `OPTIMAL_BAND` in `LT`, `processColor` from `react-native`)

```tsx
// AC 3, in BT after show() and loaded()
expect(screen.getByTestId('bio-age-ruler').props).toMatchObject({ minX: -4, minY: 0, vbWidth: 358, vbHeight: 70 });
const xs = screen.getAllByTestId('bio-age-ruler-number').map((node) => Number(node.props.x[0]));
expect(xs).toHaveLength(6);
[4, 72.4, 140.8, 209.2, 277.6, 346].forEach((x, i) => expect(xs[i]).toBeCloseTo(x));
const about = (name: string) => FIXTURE.markers.find((m) => m.name === name)!.description;
// AC 4: default, then press row('GGT'); a second test edits FIXTURE.markers descriptions through answering(network(...)).
expect(screen.getByText('An enzyme released when liver cells are stressed.')).toBeOnTheScreen();
await fireEvent.press(row('GGT'));
expect(screen.getByText(about('GGT'))).toBeOnTheScreen();
expect(screen.queryByText(about('ALT'))).toBeNull();
// AC 5
expect(OPTIMAL_BAND).toBe('#3E7A57');
for (const segment of strip().in) expect(StyleSheet.flatten(segment.props.style).backgroundColor).toBe('#3E7A57');
expect(StyleSheet.flatten(within(row('ALT')).getByTestId('labs-band').props.style).backgroundColor).toBe('#3E7A57');
expect(screen.getByTestId('labs-history-band').props.fill).toEqual({ type: 0, payload: processColor('#2F5A41') });
// AC 7
const chip = screen.getByRole('link', { name: 'LIVER · STRENGTH 9/10' });
expect(StyleSheet.flatten(chip.props.style).minHeight).toBe(38);
```

**Block C** (`marker-row.tsx` styles)

```ts
description: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19.5, marginBottom: 10 },
history: { marginBottom: -4 }, // room for the lower labels (spec u5)
chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderRadius: 3 },
```

**Block D**

```bash
TZ=America/Sao_Paulo CI=1 npx jest src/features/labs && TZ=Pacific/Auckland CI=1 npx jest src/features/labs &&
! grep -rnE "react-native-health-connect|healthkit|health-repository" src/features/labs src/features/bio-age &&
npx tsc --noEmit && npx expo lint && CI=1 npx jest &&
npx expo export --platform android --output-dir "$PWD/.cache/export" && rm -rf "$PWD/.cache/export"
```
