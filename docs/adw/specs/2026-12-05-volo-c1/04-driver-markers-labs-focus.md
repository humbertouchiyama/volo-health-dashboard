---
unit: u4
intent: volo-c1
depth: D2
packaging: chain A / sub-PR 3
after: [u2]
verify: bash -c 'f=src/features/labs/components/__tests__/labs-focus.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/labs src/shared/labs src/shared/ui && npx tsc --noEmit'
base: adw/volo-v2-f1
merge: hold
designs:
  - /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/
---

# u4: nine missing driver markers, shared marker view, focused Labs view (item 7, producer)

## Problem

Tapping a driver on Area detail jumps to the Labs tab (`area-screen.tsx` `openLabs = () => router.dismissTo('/labs')`): the marker is not in view and there is no way back. Nine drivers have no entry in `FIXTURE.markers`: Hemoglobin, RDW, Albumin, Cystatin C, BUN, HDL-C, Vitamin B12, White cells, Ferritin. u5 builds the driver panel and its "See in Labs" button. This unit builds what u5 consumes: the data, the shared marker helpers and the destination.

Design: `Labs.dc.html` (the `focus` prop and the nine added rows) and `LabsFocus.dc.html` in the designs folder. Only the focused view and the marker data are taken from them.

## Approaches

| Way | Trade-off | Pick |
|---|---|---|
| Pushed root-stack route `/labs-focus` that reuses the Labs list, with a hand-drawn tab bar | Back works by itself; Area stays mounted. Needs a tab bar outside the navigator | yes |
| `focus` param on the Labs tab (`dismissTo('/labs')`) | Keeps the real tab bar, but back to Area is lost | no (frozen ⚠) |
| Slice the list from the row above the focused one, as the artboard does | Exact first frame, but the rows above cannot be reached | no (frozen ⚠) |

## Change

### Data (`src/shared/labs/fixtures.ts`)

Append nine markers after `homocysteine`, in this order, taken from the `M` table of `Labs.dc.html` as is. Existing entries, drivers and the `LabsReport` shape do not change. Values are Feb, May, Aug, Nov.

| id | name | unit | optimal | scale | values | areas (strength) | description |
|---|---|---|---|---|---|---|---|
| `hemoglobin` | Hemoglobin | g/dL | 13.5–17.5 | 11–19 | 14.8, 14.9, 15.0, 15.1 | lung 8 | The protein in red blood cells that carries oxygen. |
| `rdw` | RDW | % | 11.5–14.5 | 10–18 | 13.3, 13.2, 13.2, 13.1 | longevity 6, lung 4 | How much your red blood cells differ in size. |
| `albumin` | Albumin | g/dL | 3.8–5.0 | 3–6 | 4.5, 4.5, 4.6, 4.6 | liver 4, longevity 3 | The main protein your liver makes. |
| `cystatinc` | Cystatin C | mg/L | 0.6–1.0 | 0.4–1.6 | 0.98, 0.97, 0.95, 0.94 | kidney 6 | A protein your kidneys filter out of the blood. |
| `bun` | BUN | mg/dL | 7–20 | 0–40 | 16, 15, 15, 14 | kidney 4 | A waste product from protein that your kidneys clear. |
| `hdl` | HDL-C | mg/dL | 40–90 | 20–100 | 49, 51, 52, 54 | heart 7, metabolic 5 | Cholesterol carried by HDL, often called good cholesterol. |
| `b12` | Vitamin B12 | pg/mL | 400–900 | 200–1100 | 540, 565, 590, 612 | brain 6 | A vitamin your nerves and red blood cells need. |
| `wbc` | White cells | K/µL | 4–10 | 2–14 | 5.8, 5.6, 5.5, 5.4 | inflammation 6 | Immune cells that rise with infection or inflammation. |
| `ferritin` | Ferritin | ng/mL | 30–300 | 0–400 | 96, 101, 106, 110 | inflammation 4 | The protein that stores iron in your body. |

All nine are in range at every draw, so out-of-range counts and the strip stay. The "All results" footer becomes "21 key biomarkers shown of 42". Marker area lists need not mirror driver lists.

### Shared marker view (new `src/shared/labs/marker-view.ts`)

Helpers move here from `use-labs.ts` unchanged in behaviour (a feature cannot import a feature). `chartGeometry` stays in `use-labs.ts`. `OPTIMAL_BAND` moves here from `marker-row.tsx`. No re-exports from the old places. Exports, exactly:

```ts
export const OPTIMAL_BAND = '#3E7A57';
export type Flag = 'IN RANGE' | 'HIGH' | 'LOW';
export type Optimal = [number | null, number];
export type MarkerSummary = {
  id: string; name: string; description: string;
  value: string; unit: string; flag: Flag; rangeText: string; change: string;
  bar: { bandLeft: number; bandWidth: number; mark: number }; // percent
};
export function flagFor(value: number, lo: number | null, hi: number): Flag;
export function barGeometry(value: number, optimal: Optimal, scale: [number, number]): MarkerSummary['bar'];
export const monthOf: (date: string) => string; // 'NOV'
export function rangeText(lo: number | null, hi: number): string; // '<100' when lo is null or 0, else '7–35'
export function changeText(values: number[], draw: number, months: string[]): string; // 'FIRST TEST' | 'NO CHANGE' | '+0.1 VS AUG'
export function markerSummary(marker: Marker, tests: LabTest[], draw?: number): MarkerSummary; // draw defaults to the latest
export function findMarker(markers: Marker[], name: string): Marker | undefined; // exact name, as in Driver.marker
export const labsFocusHref: (markerId: string, from: AreaId) => Href; // { pathname: '/labs-focus', params: { marker, from } }
```

`MarkerView` in `use-labs.ts` becomes `MarkerSummary & { chart; areas }`.

### Focused view

- Route: `src/app/labs-focus.tsx`, path `/labs-focus`. Params: `marker` (a `Marker.id`, not the name) and `from` (an `AreaId`, the area the user came from, optional). No string `marker` → `<Redirect href="/labs" />`. No change to `src/app/_layout.tsx`.
- `useLabs(focus?: { marker: string; from?: string })`: with `focus`, the filter starts at `'all'`, the default open row is the focused marker, and the ready state carries `focus: { name: string | null; from: string | null }` (marker name, area name; null when the id is unknown).
- `LabsFocusScreen({ marker, from })` in `labs-screen.tsx`:
  - Header: 44x44 back button and eyebrow `LUNG / LABS` (area name upper case), bottom line `colors.line`; padding 10 top, 12 sides. Back label `Back to Lung`. Without an area name: eyebrow `LABS`, label `Back`. The header shows in every state.
  - Back: `router.canGoBack() ? router.back() : router.replace('/labs')`. It pops to the same Area instance, so u5's panel stays open.
  - Ready: no title, panel line, draw selector, range strip or filters. The full list at the latest draw, then the footer and the next-draw card as in Labs.
  - Rows are full-bleed (`marginHorizontal: -20, paddingHorizontal: 20`); the focused row is filled `#15151B` and open. It can be closed; the fill stays.
  - In view: the anchor is the row above the focused one (the focused one when it is first). On the anchor's first `onLayout`, call `scrollTo({ y: layout.y, animated: false })` once. A later user scroll or re-layout never moves the list again.
  - Unknown marker id: the full list, nothing open or filled, no scroll.
  - Loading, empty, error and saved-copy banner behave as in Labs. Area chips still push the area.
  - Safe area: `SavedBanner` adds `insets.top` itself. Root order is banner (when saved), header, ScrollView, tab bar; the root has `paddingTop: saved ? 0 : insets.top` and the header adds no inset.
- Tab bar (`src/shared/ui/tab-bar.tsx`): a pushed route has no navigator bar. Split the drawing into one internal component used by `TabBar` and a new `export function StackTabBar({ current }: { current: 'labs' })`. It draws the same four tabs (`index` Today `/`, `scores` Scores `/scores`, `activity` Activity `/activity`, `labs` Labs `/labs`), reads insets from `useSafeAreaInsets`, and every press, the selected one included, calls `router.dismissTo(href)`.
- The Labs tab itself looks and behaves as before.

Expo Router 58: `push`, `back`, `canGoBack`, `replace` per https://docs.expo.dev/versions/v58.0.0/sdk/router/ ; `dismissTo` as already used in `area-screen.tsx`.

## Acceptance criteria

- AC 1 `FIXTURE.markers` holds 21 entries; the nine new ones equal the table above, and the fixture still passes `parseLabsReport` unchanged.
- AC 2 Every `Driver` of every area has a marker with the same name and unit whose latest value equals the driver value.
- AC 3 Labs still shows 34 in range and 8 out, the same eight out-of-range rows, and "21 key biomarkers shown of 42" under All results.
- AC 4 `marker-view.ts` exports the list above; `markerSummary` of Hemoglobin gives `15.1`, `g/dL`, `IN RANGE`, `13.5–17.5`, `+0.1 VS AUG`. `findMarker(FIXTURE.markers, 'Hemoglobin')?.id` is `hemoglobin`; `'hemoglobin'` and `'Hemo'` give undefined. After the move this prints nothing (exit 1): `git grep --untracked -nE '(function|const) (flagFor|barGeometry|monthOf|changeText|rangeText|OPTIMAL_BAND)[ (=:<]' -- src/features/labs`.
- AC 5 `/labs-focus?marker=hemoglobin&from=lung` shows the eyebrow `LUNG / LABS`, all 21 rows with Hemoglobin open, and no `Labs` title, draw selector or filter tabs.
- AC 6 Only the focused row has the `#15151B` fill.
- AC 7 Layout of the anchor row (`Homocysteine` for Hemoglobin) scrolls once to its `y`; a second layout does not scroll. For `marker=alt` the anchor is ALT.
- AC 8 Pushed from `/area/lung`, back returns to `/area/lung`. Opened with no history, back goes to `/labs`.
- AC 9 The focused view has four tabs with only Labs selected. From `/`, push `/area/lung`, then the focused view: pressing Labs lands on `/labs` with `router.canDismiss()` false (`canGoBack()` stays true there, from tab history); from a fresh run, pressing Today lands on `/` with `router.canGoBack()` and `canDismiss()` false. `push` or `replace` fail both.
- AC 10 Unknown marker id: 21 rows, none expanded. Missing `marker`: redirect to `/labs`. Missing or unknown `from`: eyebrow `LABS`.
- AC 11 `npx tsc --noEmit` passes and the existing Labs and tab-shell tests pass.
- AC 12 In the focused view: loading shows `labs-loading`; empty shows `No blood results yet` and Refresh reaches the rows; error shows `Could not load your results` and Try again reaches them; a saved copy shows the `showing what was saved` banner and Retry clears it; each keeps the back button. Pressing the open Hemoglobin row closes it and keeps the fill. The footer `21 key biomarkers shown of 42` and the next-draw card show. The chip `LUNG · STRENGTH 8/10` lands on `/area/lung`. The back label is `Back to Lung` with `from=lung` and `Back` without.
- AC 13 The test files this unit adds pass in three zones: `bash -c 'for z in UTC Pacific/Auckland America/Los_Angeles; do CI=1 TZ=$z npx jest src/features/labs/components/__tests__/labs-focus.test.tsx src/shared/labs/__tests__/marker-view.test.ts || exit 1; done'`. `marker-view.test.ts` also pins `America/Los_Angeles` and expects `monthOf('2026-11-01')` to be `NOV`.

## Declared gaps

Jest cannot see the real scroll position or the layout. The `labs-focus` render state arrives with u5; if it shows the list unscrolled, the fix is to issue the same `scrollTo` from the ScrollView's `onContentSizeChange`.

## Visual scope

The focused view has no render flow in this unit, so its `V` rows belong to u5. Measured from `Labs.dc.html` for u5, against `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/png/LabsFocus.png` (it does not exist yet): header `0,0,780,110`, list `0,110,780,1418`, tab bar `0,1528,780,160`. This unit only guards what it refactors.

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| G1 | labs | 0,0,780,1528 | base | baseline | The Labs tab looks as before: title, draws, range strip, filters and out-of-range rows |
| G2 | labs | 0,1528,780,160 | base | baseline | The tab bar looks as before with Labs selected |
| G3 | today | 0,1528,780,160 | base | baseline | The tab bar looks as before with Today selected |

## Implementation

Paths are relative to the worktree root. Render the `G` base images before step 1 (profile §23 Guard capture).

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | `src/shared/labs/__tests__/fixtures.test.ts` | Append the nine literal rows to `EXPECTED.markers` (keep u2's edits). Add test AC 2: for each `FIXTURE.areas[].drivers[]`, find by name; expect unit equal and `values.at(-1)` equal to `value` | `CI=1 npx jest src/shared/labs` → red on AC 8 deep-equal and AC 2 |
| 2 | `src/shared/labs/fixtures.ts` | Append the nine markers, one line each, same key order as existing rows; `optimalLow` is the left number of "optimal" | same → green |
| 3 | `src/features/labs/components/__tests__/labs-screen.test.tsx` | AC 4: both `toHaveLength(12)` → 21. AC 5: expected row names gain the nine names after `Homocysteine`; footer → `21 key biomarkers shown of 42`. Import `barGeometry`, `flagFor`, `OPTIMAL_BAND` from `@/shared/labs/marker-view`; keep `chartGeometry` from the hook. New `src/shared/labs/__tests__/marker-view.test.ts` (first line `/** @jest-environment ./jest/time-zone-environment.js */`): `markerSummary` and `findMarker` cases of AC 4; a `describe` with `setTimeZone('America/Los_Angeles')` in `beforeAll`, `setTimeZone(undefined)` in `afterAll`, for AC 13's `monthOf` case | `CI=1 npx jest src/features/labs src/shared/labs` → red: module missing |
| 4 | new `src/shared/labs/marker-view.ts` | Create the exports above: move `flagFor`, `barGeometry`, `monthOf`, `changeText`, the `noFloor` range text and the summary half of `toMarker`; `Href` is a type import from `expo-router` | none yet |
| 5 | `src/features/labs/hooks/use-labs.ts`, `components/marker-row.tsx`, `components/labs-screen.tsx` | `toMarker` becomes `{ ...markerSummary(marker, tests, draw), chart, areas }` (`toMarker` takes `tests`); `isOut` uses the shared `flagFor`; delete moved code; both components import `OPTIMAL_BAND` from `marker-view` | `CI=1 npx jest src/features/labs src/shared/labs` → green |
| 6 | new `src/features/labs/components/__tests__/labs-focus.test.tsx` | Tests for AC 5 to AC 10 and AC 12. `renderRouter` from `expo-router/testing-library`, with a test `_layout` (QueryClient with `gcTime: Infinity`, fake labs repository, headerless `Stack`), the real `(tabs)/_layout`, `(tabs)/labs` and `labs-focus` routes, text stubs for `(tabs)/index`, `scores`, `activity` and `area/[id]`; mock safe-area as in `labs-screen.test.tsx`. Push with `act(() => router.push(labsFocusHref('hemoglobin', 'lung')))` from `initialUrl: '/area/lung'`. AC 7: `fireEvent(screen.getByTestId('labs-row-Homocysteine'), 'layout', { nativeEvent: { layout: { x: 0, y: 900, width: 390, height: 90 } } })` twice, then `expect(ScrollView.prototype.scrollTo).toHaveBeenCalledTimes(1)` with `{ y: 900, animated: false }` (the preset's mock; clear it in `beforeEach`). AC 9 starts at `/`. AC 12 passes its own repository per case (never-resolving; empty `markers` then full; `LabsError('server')` then full; `source: 'cache'` with `savedAt` taken at call time, then network) and matches the banner by regex | `CI=1 npx jest src/features/labs` → red: route missing |
| 7 | `src/shared/ui/tab-bar.tsx` | Extract the bar drawing; keep `TabBar`'s props and `tabPress` behaviour; add `StackTabBar` | `CI=1 npx jest src/shared/ui` → green |
| 8 | `src/features/labs/hooks/use-labs.ts` | Add the `focus` argument: initial filter, default `openName` (focused name or null), `focus` on the ready state | none yet |
| 9 | `src/features/labs/components/marker-row.tsx` | New optional props `bleed`, `filled`, `onLayout`; apply them to the root `View`, which gets `testID={`labs-row-${name}`}` (the prefix must not match `/^marker-/`). `FOCUS_FILL = '#15151B'` | none yet |
| 10 | `src/features/labs/components/labs-screen.tsx` | Add `LabsFocusScreen`: `SavedBanner`, then the header (chevron path as in `area-screen.tsx`), a ScrollView with a ref reusing `Body`/`Results`, then `<StackTabBar current="labs" />`. `Results` hides the top block and sets row props when `state.focus` exists; the anchor ref guards the single scroll. Safe area as in Change: `SavedBanner` first, root `paddingTop: saved ? 0 : insets.top`, no inset on the header | none yet |
| 11 | new `src/app/labs-focus.tsx` | `useLocalSearchParams()`; non-string `marker` → `<Redirect href="/labs" />`; else `<LabsFocusScreen marker={marker} from={typeof from === 'string' ? from : undefined} />` | the `verify:` command → green |
| 12 | all | Gates 1 to 4 of profile §5, then delete `.cache/export`; compare `G1` to `G3`; run the AC 4 grep (no output) and the AC 13 loop; commit | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir "$PWD/.cache/export"` → all pass |

If `tsc` rejects `'/labs-focus'` because a stale `.expo/types` exists, regenerate it by starting the dev server once; never cast the href.
