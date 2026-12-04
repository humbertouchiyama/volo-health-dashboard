```yaml
unit: u10
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 10
after: [u9]
verify: bash -c 'f=src/features/bio-age/components/__tests__/bio-age-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/bio-age src/features/scores src/shared/scores src/shared/ui src/shared/visual && TZ=America/Los_Angeles CI=1 npx jest src/features/bio-age && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (BioAge.dc.html + png/BioAge.png)

# u10: VOLO Age

## Handoff decisions

- Q7 — The 12 units build strictly one after another (`after` edges) (decided).

## Approved answers

- Q1, Q2: no change in this unit (no health read, no permission; renders follow profile §23).
- Q3: this screen has no button without a destination.
- Decided: navigation is VOLO Age rows -> Area, back -> Today; the area texts come from the fake API.

## Problem

The Today radar centre (u8) and the Scores age mode rows (u9) push `/age`, which does not exist.

## Change

- New route `src/app/age.tsx` renders `BioAgeScreen`.
- New feature `src/features/bio-age/`: `use-bio-age.ts` over the u6 labs repository, `bio-age-screen.tsx`,
  `age-charts.tsx` (ruler, pace chart, area track).
- Two pieces u9 wrote for Scores get a second user and move to shared (D1: no feature imports another):
  `ScoreStateView` to `src/shared/ui/score-state-view.tsx`, and the signed age difference and its two
  colours to `src/shared/scores/age-delta.ts`. Scores must look and behave as before.
- Visual state `bio-age`.

### Approaches

1. **Own hook and view model over the u6 report, same `LABS_QUERY_KEY` as u8/u9 (chosen).** One cache entry; u6 types touch one file.
2. Reuse u9's `useScores`. Rejected: a feature import (rule 5), and it carries no pace data.
3. Compute pace from the test rows. Rejected: gives `+0.7`; the design and u6's `pace` say `+0.8`.

## Interfaces

```ts
// src/shared/scores/age-delta.ts
export const AGE_COLOR: { younger: '#7FB8FF'; older: '#F5B661' };
export function ageDelta(bioAge: number, age: number): number; // bioAge - age, rounded to 1 decimal
export function signedTenth(n: number): string;                // '+4.8' | '−7.5' (U+2212) | '0.0'

// src/features/bio-age/hooks/use-bio-age.ts
export type BioAgeView = {
  years: number;               // bioAge of the latest test
  chronologicalYears: number;  // profile.chronologicalAge
  pace: null | { sinceMonth: string; calendarYears: number; biologicalYears: number;
    points: { month: string; bio: number; calendar: number }[] };  // from the pace.sinceTestId test on
  areas: { id: string; name: string; bioAge: number }[];          // youngest first, then name
  lever: { areaId: string; text: string };                        // summary.focusArea, summary.biggestLever
};
export type BioAgeState =
  | { status: 'loading' } | { status: 'empty'; retry(): void }
  | { status: 'error'; retry(): void } | { status: 'ready'; data: BioAgeView };
export function toBioAgeView(report: LabsReport): BioAgeView | null; // null: no test or no area
export function useBioAge(): BioAgeState;
```

`useBioAge` uses u6's `useLabsRepository` and `LABS_QUERY_KEY` (both from `src/shared/labs/labs-context.tsx`), caches
u6's own snapshot (mapping in `select`, never in `queryFn`), `retry: false`. Data present -> `ready` or
`empty`; else pending -> `loading`; else `error`. `permissionDenied` is not in the union: lab data needs no
device permission. A cached (offline) snapshot is `ready` with no banner, as in u9: only Today has an
offline design. `pace` is `null` when `sinceTestId` matches no test or fewer than two points remain.

## Screen (BioAge.dc.html is the truth for sizes, colours and copy; 1 CSS px = 1 dp)

- **Header:** top safe-area inset; 44 dp back button labelled "Back to today" -> `router.dismissTo('/')`; eyebrow `VOLO™ AGE`. It stays in every state.
- **Hero:** `34.6` (Outfit 200, 92, `testID="bio-age-years"`), "biological years", `2.4 YOUNGER THAN 37` in blue; `n OLDER THAN 37` in amber; `SAME AS 37` in muted at 0.
- **Ruler:** viewBox 350x70, ages 25 to 50, tick per year, taller every 5 with its number; gap band between the two markers; `VOLO 34.6` and `YOU 37`, each label on the outer side of its marker. PNG omits the tick numbers: the .dc.html is truth.
- **Pace** (hidden when `pace` is null): `PACE OF AGEING · SINCE FEB`; two columns `CALENDAR` `+0.8 yrs` and `YOUR BIOLOGY` `−1.3 yrs` (biology blue below 0, amber above, text colour at 0).
- **Pace chart:** viewBox 350x130, baseline y 112, dashed calendar line, solid blue VOLO line with dots (last r 4), 0.08 blue fill between them, `CALENDAR 37.0`, first and last VOLO values, one month per test.
- **By area:** `BY AREA · VS YOUR AGE`; one row per area (min height 44): name, track with a tick at your age, bar and dot to the area age on a 28 to 44 scale (clamped), age to 1 decimal, signed difference; blue at or below your age, amber above. Row label `Liver, VOLO Age 41.8, 4.8 years older` (`younger`; `same as your age` at 0).
- **Biggest lever:** bordered card (`#3A2F1E`, radius 8), `BIGGEST LEVER`, the API text verbatim.
- **Disclaimer:** "Estimates from models in development. Not a diagnosis; review results with your doctor."
- **Navigation:** a row -> `router.push({ pathname: '/area/[id]', params: { id } })`; the card -> the same with `lever.areaId`.
- Colours and fonts: u2's `useColors` keys and `Fonts`; the design-only greys stay literals in this feature.

## Acceptance criteria

- **AC 1** Ready shows `VOLO™ AGE`, `34.6`, "biological years", `2.4 YOUNGER THAN 37` and the disclaimer.
- **AC 2** Pace shows `PACE OF AGEING · SINCE FEB`, `+0.8`, `−1.3`; the chart's accessibility label is
  "Calendar age 36.3 to 37.0 and VOLO Age 35.9 to 34.6 across 4 tests". The ruler's is
  "Age ruler from 25 to 50. VOLO Age 34.6, your age 37".
- **AC 3** Eight rows in the order Brain, Inflammation, Lung, Longevity, Heart, Metabolic, Kidney, Liver, with
  Brain `29.5` `−7.5` and Liver `41.8` `+4.8`.
- **AC 4** A row pushes `/area/[id]` with its id; the lever card shows the API text and pushes `liver`; Back calls `dismissTo('/')`.
- **AC 5** An older or equal total age gives `OLDER` or `SAME AS` copy; no pace data hides the section; nothing throws.
- **AC 6** Loading, error (retry reaches ready) and empty render with Back; a raw error message never appears.
- **AC 7** Geometry: ruler x for 37 is `168.2`, for 34.6 is `135.3`; pace x is `16, 122, 228, 334`; ages outside the
  ruler or track, a flat series and a single point give no `NaN` and stay in the viewBox.
- **AC 8** `toBioAgeView(report).pace.points.map((p) => p.month)` equals `['FEB','MAY','AUG','NOV']`, also when every
  `drawnOn` is moved to the first of its month, under `TZ=America/Los_Angeles` (run by `verify:`).
- **AC 9** The route only renders the screen; `features/bio-age` has no `console.`, storage, `fetch`, health library or
  feature import; u9's Scores tests pass unchanged except an import path.

**Declared skip, owner checks on a device:** content below the first viewport (Liver row, lever card,
disclaimer), touch, back from Scores age mode landing on Today, iOS.

## Edge and trap domains (build.md §11)

- **Health data:** lab-derived ages come only through the u6 repository; no device health read.
- **Storage:** nothing new is persisted; the cache is u6's.
- **Logging:** none. Error views use fixed copy.
- **Date/TZ:** `drawnOn` is date-only: month via `formatDayMonth` from `src/shared/health/local-date.ts`, never `new Date(string)`.
- **Sync/retry:** a read only; Retry and Refresh refetch, no queue.
- **Permissions config:** `app.json` and `package.json` untouched.

Known limit: ruler and chart labels are placed for the design's range; an age near 25 or a VOLO Age above
calendar age can clip or overlap a label. The data is the fake API's.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | bio-age | 0,0,780,460 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/BioAge.png | baseline | Back, a large 34.6 with "2.4 younger than 37", and the age ruler with VOLO and YOU markers; tick numbers per BioAge.dc.html. |
| V2 | bio-age | 0,520,780,480 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/BioAge.png | baseline | Pace of ageing: +0.8 beside −1.3 above a rising dashed line and a falling blue line over FEB to NOV. |
| V3 | bio-age | 0,1030,780,658 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/BioAge.png | baseline | By area rows from Brain 29.5 to Kidney 39.0, blue dots left of your age and an amber one right. |
| G1 | scores | 0,0,780,1688 | base | baseline | The Scores tab looks exactly as before this unit. |

## Implementation

Run from the worktree root after profile §4. API facts: https://docs.expo.dev/versions/v58.0.0/ (`sdk/router`, `sdk/svg`).
Test first (superpowers:test-driven-development). `F` = `src/features/bio-age`, `T` = `F/components/__tests__/bio-age-screen.test.tsx`.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | read only: `src/shared/labs/*.ts*`, `src/shared/scores/*`, `src/features/scores/**`, `src/shared/visual/scenario.ts`, `.maestro/visual/scores.yaml` | Note `LABS_QUERY_KEY`, `ScoreStateView`, `ageDiffLabel`, test wrapper, inset and font conventions | `ls src/shared/labs src/shared/scores src/features/scores/*` |
| 2 | none | G1 base render before any edit (§3.2a step 0) | `bash scripts/visual/render.sh scores`, kept as §23 Guard capture says |
| 3 | `src/shared/scores/__tests__/age-delta.test.ts`, `src/shared/scores/age-delta.ts` | Block A; test: `ageDelta(30.1, 37)` is `-6.9`; `signedTenth` of `4.8`, `-7.5`, `-0.04` is `+4.8`, `−7.5`, `0.0` | `CI=1 npx jest src/shared/scores` red, then green |
| 4 | `src/features/scores/hooks/use-scores.ts`, `.../components/scores-screen.tsx` | `ageDiffLabel(diff)` returns `` `${signedTenth(diff)} Y` ``; age-mode colours come from `AGE_COLOR` | `CI=1 npx jest src/features/scores` passes |
| 5 | `src/shared/ui/score-state-view.tsx` (new), `src/features/scores/components/{scores-screen,area-screen}.tsx` | Move `ScoreStateView` with its styles and skeleton, JSX unchanged; its prop type is `{ state: { status: 'loading' } \| { status: 'error' \| 'empty'; retry: () => void } }`; update imports, no re-export | `npx tsc --noEmit && CI=1 npx jest src/features/scores` |
| 6 | `T` | Block B setup; tests named `AC n …` for AC 1 to AC 6 and AC 8 | `CI=1 npx jest src/features/bio-age` fails: module missing |
| 7 | `F/hooks/use-bio-age.ts` | Interfaces and the query rules; `retry` calls `refetch`; month = `formatDayMonth(drawnOn).split(' ')[1].toUpperCase()` | `npx tsc --noEmit` clean for the hook |
| 8 | `T`, `F/components/age-charts.tsx` | Add AC 7 tests on block C; then `AgeRuler({ bio, age })`, `PaceChart({ points })` (`react-native-svg`, `width="100%"`, fixed height, `accessible`, `accessibilityRole="image"`, AC 2 labels) and `AreaTrack({ bioAge, age })` (plain Views, percent positions); element styles as in BioAge.dc.html | geometry tests pass |
| 9 | `F/components/bio-age-screen.tsx` | `BioAgeScreen()`: header, then an exhaustive `switch` on status; non-ready renders `ScoreStateView`; ready is a `ScrollView` (`testID="bio-age-ready"`, padding 12/20/32) with the sections of "Screen" | |
| 10 | `src/app/age.tsx` | `export default function AgeRoute() { return <BioAgeScreen />; }` and its import | `TZ=America/Los_Angeles CI=1 npx jest src/features/bio-age` passes |
| 11 | `src/shared/visual/scenario.ts`, `.maestro/visual/bio-age.yaml` | Add scenario `'bio-age'` with route `/age` and the same flags as `today`; flow is block D | `CI=1 npx jest src/shared/visual` passes |
| 12 | none | Boundary check (AC 9): block E | exit 0 |
| 13 | none | Gates 1 to 4 | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir "$PWD/.cache/export" && rm -rf "$PWD/.cache/export"` |
| 14 | none | Visual loop (§3.2a) for V1 to V3 and G1 | `bash scripts/visual/render.sh bio-age scores` |
| 15 | none | Run the header `verify:`, commit `feat(bio-age): VOLO Age screen (u10)` | exit 0, `git status` clean |

**Block A**

```ts
// Age difference shared by Scores and VOLO Age (spec u10).
export const AGE_COLOR = { younger: '#7FB8FF', older: '#F5B661' } as const;
export const ageDelta = (bioAge: number, age: number) => Math.round((bioAge - age) * 10) / 10;
export function signedTenth(n: number): string {
  const r = Math.round(n * 10) / 10;
  return r === 0 ? '0.0' : `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}`;
}
```

**Block B** (test setup)

```tsx
jest.mock('expo-router', () => ({ router: { push: jest.fn(), dismissTo: jest.fn() } }));
const repository = createRepository({
  client: new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline: async () => true, latencyMs: 0 })),
  cache: createMemoryLabsCache(), now: () => new Date(2026, 11, 3, 12),
});
// Render <BioAgeScreen /> inside QueryClientProvider (retry: false) and LabsRepositoryProvider.
expect(await screen.findByTestId('bio-age-years')).toHaveTextContent('34.6');
expect(screen.getAllByRole('button', { name: /, VOLO Age / }).map((r) => r.props.accessibilityLabel.split(',')[0]))
  .toEqual(['Brain', 'Inflammation', 'Lung', 'Longevity', 'Heart', 'Metabolic', 'Kidney', 'Liver']);
// AC 5, 6: jest.spyOn(repository, 'getReport') with an edited snapshot, a rejection, or a pending promise.
// SVG text is asserted through the chart's accessibility label, not getByText.
// AC 8: mid-month dates would hide a UTC parse (spec u10).
const firsts = { ...FIXTURE, tests: FIXTURE.tests.map((t) => ({ ...t, drawnOn: `${t.drawnOn.slice(0, 8)}01` })) };
for (const report of [FIXTURE, firsts])
  expect(toBioAgeView(report)?.pace?.points.map((p) => p.month)).toEqual(['FEB', 'MAY', 'AUG', 'NOV']);
```

**Block C** (pure, exported from `age-charts.tsx`)

```ts
// Design geometry (spec u10).
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const rulerX = (age: number) => 4 + ((clamp(age, 25, 50) - 25) / 25) * 342;
export const trackPercent = (age: number) => ((clamp(age, 28, 44) - 28) / 16) * 100;
export function paceGeometry(points: { bio: number; calendar: number }[]) {
  const all = points.flatMap((p) => [p.bio, p.calendar]);
  const hi = Math.max(...all);
  const span = hi - Math.min(...all) || 1;
  const y = (v: number) => 18 + ((hi - v) / span) * 62;
  const x = (i: number) => (points.length === 1 ? 175 : 16 + (i * 318) / (points.length - 1));
  return points.map((p, i) => ({ x: x(i), bioY: y(p.bio), calendarY: y(p.calendar) }));
}
```

Ruler: tick `y1 38`, `y2` 24 (every 5, `#5C5F68`) or 31 (`#2A2B30`), numbers at y 54; band y 22 h 16 from the
smaller marker x; markers y 10 to 40; labels at y 8, 4 dp off their marker. Pace labels: `CALENDAR n` at last
x, `calendarY - 6`, end; last VOLO value at `bioY + 17`, end; first at `bioY + 14`, start; months at y 126, middle.

**Block D**

```yaml
appId: dev.practice.healthdashboard
---
- stopApp
- clearState
- openLink: healthdashboard://visual/bio-age
- extendedWaitUntil:
    visible:
      id: bio-age-ready
    timeout: 180000
- waitForAnimationToEnd
```

**Block E**

```bash
bash -c 'f=src/app/age.tsx; [ $(wc -l < "$f") -le 10 ] && ! grep -rnE "console\.|AsyncStorage|react-native-health-connect|healthkit|(^|[^A-Za-z])fetch\(|features/(connect|today|scores|activity|labs)" src/features/bio-age'
```
