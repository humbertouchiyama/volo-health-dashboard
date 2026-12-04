```yaml
unit: u12
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 12
after: [u6, u9, u11]
verify: bash -c 'f=src/features/labs/components/__tests__/labs-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/labs src/shared/ui src/shared/labs src/shared/visual src/features/today src/features/scores && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (artboard `Labs.dc.html`, `png/Labs.png`; offline banner copy from `StateScores.dc.html`)

# u12: Labs tab

## Handoff decisions

- Q7 — The 12 units build strictly one after another (`after` edges) (decided).

## Approved answers

- **Q3** "Full report", "Reschedule" and "Upload results" are drawn as designed and do nothing. Q1 and Q2 do not apply.
- **Decided (u6 and u12):** the next-draw weekday is computed from the date: `TUE 12 JAN`.

## Problem

After u2 the Labs tab is a placeholder. u6 serves four blood draws through the labs repository and u9
adds `/area/[id]`, but nothing shows the results or links a marker to the areas it drives.

## Change

`LabsScreen` in `src/features/labs/`, rendered by the thin route `src/app/(tabs)/labs.tsx`, top to bottom
as in `Labs.dc.html`: title and panel line; draw selector (FEB, MAY, AUG, NOV, and a disabled NEXT JAN);
one strip of one segment per panel biomarker with in/out counts; filter "Out of range" / "All results";
expandable marker rows (value, range bar, flag, change, history chart, area chips); footer line with
"Full report"; next-draw card with "Reschedule" and "Upload results".

**Approaches.** Chosen: a pure view-model function in the hook, component-local selection, `react-native-svg`.
Rejected: a Zustand store (no other screen reads it, D4); a chart library (a band, a line and four dots).

Non-goals: biomarkers beyond those u6 serves, booking, upload, report, deep-linking into a marker,
persisting the selection, theme or tab bar changes.

## What this unit consumes

From u6 (`src/shared/labs/`; landed code is the truth, only `use-labs.ts` adapts): `useLabsRepository().getReport()`
returns `LabsSnapshot`, a union: `{ source: 'network', report, savedAt }` or
`{ source: 'cache', report, savedAt, reason: 'offline' | 'server' }`. Used: `report.tests[].drawnOn` (date-only, oldest first),
`panel.{name, markerCount}`, `markers[]` (`optimalLow` may be `null`, `optimalHigh`, `scaleLow`, `scaleHigh`,
`values`, `areas[{area, strength}]`), `areas[]` (chip name by id; the `AreaId` is the `/area/[id]` param) and
`nextDraw.{at, note}`. u6's parser rejects a `values` length that differs from `tests`, so no missing-value case exists.

Also from u6: `LABS_QUERY_KEY`, exported by `src/shared/labs/labs-context.tsx`. `useLabs` queries with that key,
`queryFn: () => repository.getReport()`, so the cached data is the raw `LabsSnapshot`; the view mapping runs
outside `queryFn`. Today, Scores and Labs share that entry. u6 serves ALT with `optimalLow: 7`; this unit
does not edit `src/shared/labs/`.

## Rules of the view model

- In range: `lo <= value <= hi` (inclusive; a `null` lo has no lower bound). Flag `IN RANGE`, `HIGH` or `LOW`.
- Out count = listed markers out of range at the selected draw; in count = panel size minus it
  (unlisted markers count as in range, as in the design). The strip puts the out segments last.
- Range text `<hi` when optimal lo is `null` or 0, else `lo–hi` (en dash).
- Change against the previous draw, difference rounded to 2 decimals: `▲ n VS AUG`, `▼ n VS AUG`,
  `NO CHANGE`, or `FIRST TEST` at the oldest draw.
- Bar position: `(v - scaleLo) / (scaleHi - scaleLo)`, clamped to 0..100 percent; a `null` optimal lo counts as 0.
- Chart (viewBox 350x64): `lo = min(optLo || scaleLo, all values)` (`null` as 0 here), `hi = max(optHi, all values)`, pad both
  by 15% of the span; `y = 46 - (v - lo) / (hi - lo) * 40`; `x = 20 + i * 103`; dots and line only up to the
  selected draw; selected dot r 4 filled with the background, others r 2.5 filled with the status colour;
  band from `y(optHi)` to `y(max(optLo ?? 0, lo))`; label `FEB 31` at y 62 under each dot.
- Defaults: latest draw, filter "Out of range", open row = first out-of-range marker of the latest draw
  (ALT). One row open at most; pressing it again closes it. Changing draw or filter keeps the open name.
- Draw months and years come from `drawnOn`; the NEXT month comes from the date part of `nextDraw.at`.

## Screen state

`loading | empty | error | ready` (D3; no permission exists for lab data). The header "Labs" renders in every
state (u2's shell test needs it). `ready` carries `savedLabel`
when `source` is `cache`. Loading: a plain skeleton (`testID="labs-loading"`). Empty (no draw or no marker):
"No blood results yet". Error (no data at all): "Could not load your results" with "Try again". Saved
copy: banner "Offline · showing what was saved at 07:40" with "Retry" (`reason: 'server'` starts "Couldn't
update" in place of "Offline"); a copy saved on an earlier local day reads "saved on 2 Dec". If an earlier unit left an offline banner in `src/shared/`, reuse it; never
import another feature.

## Acceptance criteria

`T` = `src/features/labs/components/__tests__/labs-screen.test.tsx`. AC 1 to AC 12 are named tests in `T`.
Ready cases use u6's repository over its fake transport with no delay; other states use a stub.

- **AC 1** Header "Labs" (role header) in every state; ready also shows "COMPREHENSIVE PANEL · 42 BIOMARKERS".
- **AC 2** Selector shows FEB, MAY, AUG, NOV under "2026" and JAN under "NEXT"; NOV is selected; NEXT is
  disabled and pressing it changes nothing.
- **AC 3** At NOV: 42 strip segments, 8 in the out colour; "34 IN RANGE", "8 OUT OF RANGE".
- **AC 4** AUG gives 35 / 7 and ALT `44`, `▲ 8 VS MAY`; MAY gives 34 / 8; FEB gives 35 / 7 and, on All
  results, `FIRST TEST`; history dots stop at the selected draw.
- **AC 5** "Out of range" lists, in order, ALT, GGT, Triglycerides, ApoB, LDL-C, eGFR, Creatinine,
  Omega-3 index, footer "8 of 42 out of optimal range". "All results" lists 12, footer
  "12 key biomarkers shown of 42". A draw with nothing out of range lists no row and shows its `0 of 42` footer.
- **AC 6** Rows read: ALT `52`, `U/L`, `OPTIMAL 7–35`, `HIGH`, `▲ 8 VS AUG`; eGFR `LOW`; Triglycerides
  `OPTIMAL <100`; Creatinine `▼ 0.02 VS AUG`; HbA1c `IN RANGE`, `NO CHANGE`.
- **AC 7** ALT is open: its chart's accessibility label is "ALT across tests: 31, 36, 44, 52. Optimal 7 to 35"
  and it shows chips "LIVER · STRENGTH 9/10" and "METABOLIC · STRENGTH 5/10". Pressing ALT closes it;
  pressing GGT opens GGT only. Rows expose `expanded` in their accessibility state.
- **AC 8** Pressing the LIVER chip calls `router.push({ pathname: '/area/[id]', params: { id } })` once with
  the liver area id from the data (`expo-router` mocked).
- **AC 9** "Full report", "Reschedule" and "Upload results" are buttons; pressing them calls no router
  function and no repository read.
- **AC 10** The card reads `NEXT DRAW · <weekday> <day> <MON> · 08:00` computed from the data's date
  (2027-01-12 gives `TUE 12 JAN`) and the data's preparation text.
- **AC 11** Loading, empty, error and saved-copy states (both cache reasons) show as above. "Try again" and "Retry" read again
  and reach fresh rows without a banner. A failed read never shows the raw error text.
- **AC 12** Pure functions: ALT bar band left 8.75%, width 35%, mark 65%; a value beyond the scale clamps
  to 100%; ALT chart `x` = 20, 123, 226, 329 and the NOV `y` = 10.6 (one decimal); value equal to `hi` is in range.
- **AC 13** The route is thin, renders `LabsScreen`, and the layers hold; this exits 0:

```bash
f="src/app/(tabs)/labs.tsx"
[ "$(wc -l < "$f")" -le 40 ] && grep -q "LabsScreen" "$f" && ! grep -qE "useQuery|fetch" "$f" &&
! grep -rnE "console\.|AsyncStorage|react-native-health-connect|(^|[^[:alnum:]_.])fetch\(|features/(today|scores|bio-age|activity|connect)" src/features/labs
```

- **AC 14** These pass (delete `.cache/export` after):

```bash
npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir "$PWD/.cache/export"
```

- **AC 15** `scenario.test.ts`: `resolveScenario('labs', true)` has route `/labs` and network `online`.
- **AC 16** The `src/features/labs` tests pass in both zones below and assert draw months FEB, MAY, AUG, NOV, the
  heading `NEXT DRAW · TUE 12 JAN · 08:00`, and the saved-copy label for a `savedAt` built from local parts
  (`new Date(2026, 11, 3, 7, 40).toISOString()` reads `07:40`; the 2nd reads `saved on 2 Dec`), with `Date` faked to 3 Dec.

```bash
TZ=America/Sao_Paulo CI=1 npx jest src/features/labs && TZ=Pacific/Auckland CI=1 npx jest src/features/labs
```

**Declared skip, owner checks on a device:** touch, scrolling to the footer and next-draw card, a chip
opening the area screen, the real offline switch, iOS.

## Edge and trap domains (build.md §11)

- **Health data:** lab values come only from the u6 repository; no device health read, no permission.
- **Storage:** this unit persists nothing. The saved copy is u6's cache; selection is memory only.
- **Logging:** no `console.` line; error views use fixed copy, never a value or a raw error message.
- **Date/TZ:** `drawnOn` is date-only: parse with `parseLocalDate` from `@/shared/health/local-date`, never
  `new Date(string)`. `nextDraw.at` is local wall time `YYYY-MM-DDTHH:mm`: split at `T`, pass only the date part to
  `parseLocalDate`, show the time part as served. `savedAt` is an instant, shown in local time (AC 16).
- **Sync/retry:** reads only, so a retry needs no idempotency key. `retry: false` on the query.
- **Permissions config:** `app.json` untouched.

## Design deviations

- Decided: `Labs.dc.html` prints "MON 12 JAN", but 12 Jan 2027 is a Tuesday; the computed weekday is shown.
- `Labs.png` wraps "Out of range" (exporter artefact): render both filter labels on one line.
- `Labs.png` misses the chart's SVG labels: `Labs.dc.html` is the truth there.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | labs | 0,0,780,340 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Labs.png | baseline | Title Labs, the 42 biomarker line, and four draws with NOV selected before a violet NEXT JAN |
| V2 | labs | 0,350,780,240 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Labs.png | baseline | A strip with 8 coral segments at the right, 34 in range, and Out of range underlined on one line |
| V3 | labs | 0,590,780,480 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Labs.png | baseline | ALT 52 open with range bar, rising four-dot chart with month labels, and two area chips |
| V4 | labs | 0,1070,780,458 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Labs.png | baseline | GGT 41 and Triglycerides 168 rows marked HIGH, then the top of ApoB |
| G1 | labs | 0,1528,780,160 | base | baseline | The four-tab bar is unchanged, with Labs marked active |

## Implementation

Run from the worktree root after profile §4 provisioning. Before row 1 read `src/shared/labs/`,
`src/shared/health/local-date.ts`, `src/constants/theme.ts`, `src/app/_layout.tsx`, `src/app/(tabs)/labs.tsx`,
`.maestro/visual/smoke.yaml`, `src/shared/visual/scenario.ts`, profile §23 and `Labs.dc.html`.
`L` = `src/features/labs`. Sizes, spacing, letter spacing and colours are those of `Labs.dc.html`
(1 CSS px = 1 dp); use u2's theme tokens and font families where the value matches, else a constant in
the component file. Tests use the async `render` and `fireEvent` of Testing Library as the repo does.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | `.maestro/visual/labs.yaml` | Base form, block C: it needs only what exists at BASE and waits on the u2 placeholder's "Labs" | file exists |
| 2 | none | Base render for G1, before any code edit (§3.2a step 0) | `bash scripts/visual/render.sh labs`, kept where §23 Guard capture says |
| 3 | `src/shared/visual/scenario.ts`, `src/shared/visual/__tests__/scenario.test.ts` | AC 15 test first, then add `scenarios.labs`: route `/labs`, flags as `smoke` | `CI=1 npx jest src/shared/visual` passes |
| 4 | `$T` | Write the AC 12 tests against block A | `CI=1 npx jest src/features/labs` fails: module missing |
| 5 | `L/hooks/use-labs.ts` | Block A exports, implementing "Rules of the view model" | AC 12 passes |
| 6 | `$T` | Add AC 1 to AC 7 and AC 10 tests (query client and u6's `LabsRepositoryProvider`; `jest.mock('expo-router')`) | red |
| 7 | `L/hooks/use-labs.ts` | `useLabs()`: query per "What this unit consumes", map to `LabsState` outside `queryFn`; draw, filter, open row in `useState`; `'use no memo'` so today's date is read each render | `npx tsc --noEmit` passes |
| 8 | `L/components/marker-row.tsx` | `MarkerRow({ marker, open, onToggle, onArea })`: pressable header (name, value, unit), range bar, `OPTIMAL … · FLAG` and change; when open, the `Svg` chart (`Rect` band, `Polyline`, `Circle` dots, `Text` labels; `width="100%"`, height 64, `viewBox="0 0 350 64"`, `accessible` with the history label) and wrapping chips | used by row 9 |
| 9 | `L/components/labs-screen.tsx` | `LabsScreen`: safe area and scroll view; header in every state, selector (`tab` role, `selected`/`disabled` state), strip (`testID="labs-strip-in"` / `"labs-strip-out"` per segment), filter tabs (`numberOfLines={1}`), rows, footer, card; Q3 buttons have no handler; state views and banner; an exhaustive `switch` with return type `ReactElement` | AC 1 to AC 7, AC 10 pass |
| 10 | `src/app/(tabs)/labs.tsx` | Block B | route renders the screen |
| 11 | `$T` | Add AC 8, AC 9, AC 11 and AC 16 assertions; then fix until green | AC 16 command passes |
| 12 | `.maestro/visual/labs.yaml` | Final form: replace both `openLink` steps and the two waits with one `openLink: healthdashboard://visual/labs` and a wait on "ALT" | file exists |
| 13 | none | Layer check and gates | AC 13 and AC 14 commands exit 0 |
| 14 | none | Visual loop (§3.2a, §23): render `labs`, compare V1 to V4 and G1, fix, repeat | result table returned |
| 15 | none | Run the header `verify:`, then commit `feat(labs): Labs tab with draw selector, range strip and markers` | exit 0 |

Block C (base form of the flow):
```yaml
appId: dev.practice.healthdashboard
---
- stopApp
- clearState
- openLink: healthdashboard://visual/smoke
- extendedWaitUntil:
    visible:
      id: visual-ready
    timeout: 180000
- openLink: healthdashboard:///labs
- extendedWaitUntil:
    visible: "Labs"
    timeout: 60000
- waitForAnimationToEnd
```

Block A, the exports of `L/hooks/use-labs.ts` (input types are u6's; these are the output):
```ts
export type Flag = 'IN RANGE' | 'HIGH' | 'LOW';
export type Filter = 'out' | 'all';
export type ChartPoint = { x: number; y: number; label: string; selected: boolean };
export type MarkerView = {
  name: string; value: string; unit: string; flag: Flag; rangeText: string; change: string;
  bar: { bandLeft: number; bandWidth: number; mark: number }; // percent
  chart: { points: ChartPoint[]; bandY: number; bandHeight: number; label: string };
  areas: { id: string; name: string; strength: number }[];
};
export type LabsView = {
  panelLine: string;
  draws: { top: string; month: string; selected: boolean; disabled: boolean }[];
  inRange: number; outOfRange: number; filter: Filter; markers: MarkerView[]; footer: string;
  next: { heading: string; preparation: string };
};
export type LabsState =
  | { status: 'loading' }
  | { status: 'empty'; retry(): void }
  | { status: 'error'; retry(): void }
  | { status: 'ready'; data: LabsView; openName: string | null; savedLabel?: string; retry(): void;
      selectDraw(index: number): void; setFilter(filter: Filter): void; toggle(name: string): void };

export function flagFor(value: number, lo: number | null, hi: number): Flag;
export function barGeometry(value: number, optimal: [number | null, number], scale: [number, number]): MarkerView['bar'];
export function chartGeometry(values: number[], upTo: number, optimal: [number | null, number], scaleLo: number):
  { points: { x: number; y: number }[]; bandY: number; bandHeight: number };
export function useLabs(): LabsState;
```

Block B:
```tsx
import { LabsScreen } from '@/features/labs/components/labs-screen';

export default function Labs() {
  return <LabsScreen />;
}
```
