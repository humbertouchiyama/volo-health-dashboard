```yaml
unit: u9
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 9
after: [u8]
verify: bash -c 'for f in src/features/scores/components/__tests__/scores-screen.test.tsx src/features/scores/components/__tests__/area-screen.test.tsx "src/app/(tabs)/scores.tsx" "src/app/area/[id].tsx"; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; for f in "src/app/(tabs)/scores.tsx" "src/app/area/[id].tsx"; do [ "$(wc -l < "$f")" -le 40 ] || { echo "VERIFY long route $f"; exit 1; }; ! grep -qE "useQuery|fetch" "$f" || { echo "VERIFY logic in route $f"; exit 1; }; done; ! grep -rnE --exclude-dir=__tests__ "react-native-health-connect|react-native-healthkit|fetch\(|AsyncStorage|expo-sqlite|expo-secure-store|console\.|features/(connect|today|activity|labs|bio-age)|\.\./\.\./(connect|today|activity|labs|bio-age)/" src/features/scores && CI=1 npx jest src/features/scores src/shared/ui src/shared/visual && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (ScoreMap.dc.html + png/ScoreMap.png; Area.dc.html + png/Area.png)

# Scores tab and Area detail

## Approved answers

- Q3 (decided): the Scores share button is drawn as designed and does nothing.
- Q1, Q2: no change in this unit (no health read, no permission; renders follow §23).

## Problem

The Scores tab is the u2 placeholder, and the "Open" and moved rows on Today (u8) point at `/area/[id]`, which does not exist.

## Change

- `src/app/(tabs)/scores.tsx` renders `ScoresScreen`; new `src/app/area/[id].tsx` renders `AreaScreen`.
- New feature `src/features/scores/`: one hook (`use-scores.ts`) over the u6 labs repository, two screens, the Area charts (`react-native-svg`).
- The `.dc.html` files are the truth for layout, sizes, colours and copy. PNGs miss the loop-drawn SVG text (curve axis labels, history values and months). Age mode and the seven other areas have no PNG.

## Upstream contract

Reuse u6 (`useLabsRepository` and `LABS_QUERY_KEY` from `src/shared/labs/labs-context.tsx`, `LabsReport`, the `LabsSnapshot` union) and u8's `src/shared/scores/score-status.ts` (`AreaId`, `ScoreStatus`, `STATUS_COLOR`, `percentileForAge`, `scoreChange`). Dates use `parseLocalDate` / `formatDayMonth` from `src/shared/health/local-date.ts` (`formatDayMonth` gives `18 Nov`; the month is its second word, uppercased). Never copy these, never import from `features/today`. Only `use-scores.ts` touches u6 types; landed code wins over a name here.

`use-scores.ts` caches u6's `LabsSnapshot` under `LABS_QUERY_KEY` (`queryFn: () => repository.getReport()`, `retry: false`) and maps `snapshot.report` with `select`. The union is `source: 'network'` or `source: 'cache'` (which adds `reason: 'offline' | 'server'`), both with `report` and `savedAt`; these screens read neither `savedAt` nor `reason`. A thrown `LabsError` is `error`. It exposes:

```ts
export type AreaView = {
  id: AreaId; name: string; status: ScoreStatus; score: number; previousScore: number | null; potential: number;
  bioAge: number; history: { date: string; score: number }[]; // oldest first, date is YYYY-MM-DD
  drivers: { name: string; value: string; points: number }[]; actions: string[];
};
export type ScoresView = {
  peer: { label: string; ageFrom: number; ageTo: number }; age: number; testDate: string; areas: AreaView[];
  scoresNote: string; ageNote: string; modelLine: string;
};
export type ScoresState =
  | { status: 'loading' } | { status: 'error'; retry: () => void }
  | { status: 'empty'; retry: () => void } | { status: 'ready'; data: ScoresView };
```

Mapping: `score` / `previousScore` are the last two of `area.scores`; `history` zips `tests[i].drawnOn` with `scores[i]`; `age` is `profile.chronologicalAge`; driver `value` is `` `${value} ${unit}` ``; the notes are `summary.scoresNote` and `summary.ageNote`; `modelLine` is `MODEL {name} {version} · REFERENCE {reference}` uppercased; status is `area.status`.

u6 data is used as is. The note text is served by u6 and matches the data: `scoresNote` ends `Liver has the most.` (the drawn "Metabolic" does not: Liver has 75 points to gain, Metabolic 70).

## Behaviour

### Scores
- Header "Scores", share button (label "Share scores", no action), subtitle `{n} AREAS · VS MEN 35–39 · 18 NOV`. The title `Scores` has `accessibilityRole="header"` and renders in every state (the u2 shell test depends on it).
- Two tabs, `VOLO™ Score` (default) and `VOLO™ Age`; the mode is local component state.
- `sortAreas` uses u6's tie rule: score ascending, then change since the previous test ascending (no previous test counts as 0). Both modes and the Area chips use this one order: Liver, Kidney, Metabolic, Heart, Longevity, Lung, Brain, Inflammation.
- Score mode: head `LOWEST FIRST`, ticks `150`, `AVG 200`, `250`; position `clamp((v-140)/140)`. Row: name, STATUS, track with average tick, headroom span, score dot, potential ring, score, and `scoreChange(score, previousScore)` label and colour (`▲ 4`, `▼ 11`, `— 0`).
- Age mode: head `YEARS`, ticks `30`, `YOU {age}`, `45`; position `clamp((v-25)/25)`. Row: `OLDER` (bio age above age, #F5B661) or `YOUNGER` (#7FB8FF), span from age to bio age, no ring, bio age to 1 decimal, difference `+4.8 Y` / `−7.5 Y` / `0.0 Y`.
- Legend per mode as drawn, then the note, then the model line (`MODEL JUPITER 1.2 · REFERENCE UK BIOBANK`).
- The note is `scoresNote` in score mode and `ageNote` in age mode, verbatim from the API.
- Row press: score mode `router.push({ pathname: '/area/[id]', params: { id } })`; age mode `router.push('/age')` (screen arrives in u10).

### Area
- Back button (label "Back to scores"): `router.back()`, or `router.replace('/scores')` when `canGoBack()` is false. Eyebrow `SCORES /`.
- Horizontal chips (role tab) in the shared order; the selected one is underlined in its status colour and scrolled into view. A press calls `router.setParams({ id })`: the route param is the only selection state.
- An id not in the data, once ready, redirects to `/scores`.
- `POOR · LIVER`, score (76, weight 200, tabular), `POTENTIAL 256`, `▼ 11 SINCE AUG` / `▲ n SINCE AUG` / `NO CHANGE SINCE AUG`.
- `Higher than 19% of men aged 35–39` (`percentileForAge`; `men` is the first word of the peer label, lowercased), then the curve: viewBox 350x150, mean 200, sd 22, domain 130..270, baseline y 124, fill up to the score, YOU marker, dashed POTENTIAL marker (x capped at 340), ticks 150..250 with `AVG 200`. Score and potential x clamp to the domain.
- `WHAT'S DRIVING IT · POINTS`: `← LOWERS` / `RAISES →`; one row per driver with value, bar from the centre of width `min(|points|/24, 1) * 50%`, signed points with U+2212 for minus; footnote as drawn.
- `LAST 4 TESTS`: viewBox 350x96, dashed 200 line labelled `200`, polyline and dots with value above and month below. `lo = min(195, min) - 4`, `hi = max(205, max) + 4`, `y = 76 - (v-lo)/(hi-lo)*58`, `x = 16 + i*318/(n-1)` (n = 1: x = 175).
- `WHAT MOVES IT`: actions numbered `01`, `02`; then the disclaimer "Estimates from models in development. Not a diagnosis; review results with your doctor."
- Driver press: `router.dismissTo('/labs')`. Action press: `router.dismissTo('/activity')`.

### States (both screens)
Loading: skeleton blocks, `testID="scores-loading"`. Error: "Could not load your results" + "Try again". Empty (no areas or no test): "No results yet" + "Refresh". No raw error text is shown. `permissionDenied` is not in this union: lab data needs no device permission. Area keeps its Back button in every state. If no earlier test exists, the delta is omitted. A snapshot with `source: 'cache'` is `ready` like a network one, whatever its `reason`.

## Acceptance criteria

- AC 1 Score mode shows the subtitle and eight rows in the order above, each with status, score and delta (Liver `181`, `POOR`, `▼ 11`; Metabolic `— 0`).
- AC 2 Pressing `VOLO™ Age` shows `YEARS`, `YOU 37`, Liver `41.8` `OLDER` `+4.8 Y`, Brain `29.5` `YOUNGER` `−7.5 Y`, same order, and the fixture's `ageNote`; score mode shows `scoresNote` ending `Liver has the most.`
- AC 3 A row press pushes `/area/[id]` with that id in score mode and `/age` in age mode.
- AC 4 Area for Liver shows `POOR · LIVER`, `181`, `256`, `▼ 11 SINCE AUG`, `19%`, four drivers (`−11`, `−7`, `−3`, `+2`), history `204 198 192 181` with `FEB MAY AUG NOV`, two actions and the disclaimer.
- AC 5 Chips follow the shared order; pressing Kidney calls `router.setParams` with its id; rendering with that id shows Kidney. `sortAreas` puts the smaller change first on equal scores, even against name or input order.
- AC 6 Back, driver, action and unknown-id navigation behave as described.
- AC 7 Loading, error (with working retry) and empty render on both screens; a raw error message never appears.
- AC 8 Chart geometry produces no `NaN` and stays in the viewBox for a score outside 130..270, one history point and flat history.
- AC 9 Test dates render without shifting a day (`18 NOV`, `SINCE AUG`, `FEB MAY AUG NOV`) under `TZ=America/Los_Angeles`.
- AC 10 Both route files are at most 40 lines with no `useQuery` or `fetch` (checked by `verify`).
- AC 11 `features/scores` has no health library, `fetch(`, cross-feature import, `AsyncStorage` or other storage module, or `console.` (boundary grep in `verify`).
- AC 12 A repository answering with a `source: 'cache'` snapshot, for `reason` `offline` and `server`, renders `ready` on both screens.
- AC 13 The `Scores` header is present in loading, error, empty and ready states.
- AC 14 `scenarios.scores` routes to `/scores` and `scenarios.area` to `/area/liver`; both resolve (test in `src/shared/visual`).

## Trap domains

- health data: scores, drivers and bio ages come only through the u6 repository; no health library call, no `fetch` in `features/scores`.
- storage: nothing new is stored; offline shows whatever u6's last-good cache returns as `ready` (no banner: only Today has an offline design).
- logging: no `console.` call; no value or id in error copy.
- date/TZ: test dates are date-only strings. Format only through `local-date.ts`; never `new Date('YYYY-MM-DD')` (UTC midnight shifts the day).
- sync/retry: retry and refresh refetch a read only; no write, no queue.
- permissions config: untouched.

## Known limits

- Action texts are fake-API copy shown verbatim, so a number inside one ("You are at 95 this week") does not follow real Health Connect data.
- Chip auto-scroll, `dismissTo` landing on the tab, and touch are not covered by a gate or a render: check on a device.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | scores | 0,0,780,360 | ScoreMap.png | baseline | The title, share icon, subtitle, two tabs and the 150 / AVG 200 / 250 column head. |
| V2 | scores | 0,360,780,975 | ScoreMap.png | baseline | Eight area rows, Liver first, each with a coloured dot, potential ring, score and change. |
| V3 | scores | 0,1340,780,188 | ScoreMap.png | baseline | The legend and the start of the explanation above the tab bar. |
| V4 | area | 0,0,780,460 | Area.png | baseline | Back, area chips with Liver underlined, and 181 with potential 256. |
| V5 | area | 0,470,780,370 | Area.png | baseline | "Higher than 19%" and the bell curve with YOU and POTENTIAL markers; axis labels per Area.dc.html. |
| V6 | area | 0,870,780,590 | Area.png | baseline | Four driver bars, three to the left in coral and Albumin to the right in green. |
| V7 | area | 0,1480,780,208 | Area.png | baseline | The Last 4 Tests heading and a falling line that starts above the 200 mark and crosses below it; values and months per Area.dc.html. |
| G1 | today | 0,0,780,1688 | base | baseline | Today looks exactly as before this unit. |

## Implementation

Test first (superpowers:test-driven-development). Run from the worktree root. Before step 1, take the G1 base render: `bash scripts/visual/render.sh today`.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | read only: `src/shared/labs/*.ts`, `src/shared/scores/score-status.ts`, `src/shared/health/local-date.ts`, `src/shared/visual/scenario.ts`, `src/features/today/{hooks/use-today.ts,components/today-screen.tsx,components/__tests__/today-screen.test.tsx}`, `src/constants/theme.ts` | Confirm the Upstream contract names, the labs query key, font and inset conventions, test wrapper. | `ls src/shared/labs src/shared/scores src/shared/visual` |
| 2 | `src/features/scores/components/__tests__/scores-screen.test.tsx` | Tests for AC 1, 2, 3, 7, 9, 12, 13 on `ScoresScreen` and the `sortAreas` case of AC 5, u6's `createRepository` with `createFakeTransport({ isOnline, latencyMs: 0 })` and `createMemoryLabsCache()` inside `LabsRepositoryProvider`, `expo-router` mocked (`router`, `useLocalSearchParams`, `Redirect`). | `CI=1 npx jest src/features/scores` fails: module not found |
| 3 | `src/features/scores/hooks/use-scores.ts` | `useScores(): ScoresState` per Upstream contract; export pure `sortAreas` and `ageDiffLabel(diff)`. | `npx tsc --noEmit` clean for the hook |
| 4 | `src/features/scores/components/scores-screen.tsx` | `ScoresScreen` per Behaviour, `ScrollView` padding 22/20/28, rows `minHeight: 60`, a11y label per row (`Liver, 181, Poor, down 11 since August`; age mode `Liver, VOLO Age 41.8, 4.8 years older`). Export `ScoreStateView({ state })` for loading, error and empty; `ScoresScreen` renders its header above it. | |
| 5 | `src/app/(tabs)/scores.tsx` | Replace the placeholder: default export returns `<ScoresScreen />`. | `CI=1 npx jest src/features/scores` passes |
| 6 | `src/features/scores/components/__tests__/area-screen.test.tsx` | Tests for AC 4 to 9, 12 and 13 (Area has Back, not the header); AC 8 asserts on the exported geometry functions. | same command fails: module not found |
| 7 | `src/features/scores/components/area-charts.tsx` | `curveGeometry(score, potential)` and `historyGeometry(scores)` (pure, below), `DistributionCurve`, `DriverBars`, `HistoryChart`; each chart has `accessibilityRole="image"` and the design's label. | |
| 8 | `src/features/scores/components/area-screen.tsx` | `AreaScreen({ id }: { id: string })` per Behaviour; chip `ScrollView` calls `scrollTo` from the selected chip's `onLayout` x minus 20; reuses `ScoreStateView`. | |
| 9 | `src/app/area/[id].tsx` | `const { id } = useLocalSearchParams();` return `<AreaScreen id={id} />` when a string, else `<Redirect href="/scores" />`. | `TZ=America/Los_Angeles CI=1 npx jest src/features/scores` passes |
| 10 | `src/shared/visual/__tests__/scenario.test.ts`, `src/shared/visual/scenario.ts`, `.maestro/visual/{scores,area}.yaml` | Test first (AC 14). Add `scenarios.scores` (route `/scores`) and `scenarios.area` (route `/area/liver`) with the same flags as `scenarios.today`. Flows copy `today.yaml`, open `healthdashboard://visual/scores` and `healthdashboard://visual/area`, and wait for `LOWEST FIRST` and `WHAT'S DRIVING IT · POINTS`. | `CI=1 npx jest src/shared/visual`; `bash scripts/visual/render.sh scores area today`, then the §3.2a compare loop |
| 11 | all | Gates. | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir "$PWD/.cache/export" && rm -rf "$PWD/.cache/export"` |
| 12 | all | Run the header `verify:` (exit 0), then commit: `feat(scores): scores tab and area detail (u9)`. | `git status` clean |

Geometry for step 7:

```ts
// Design geometry (spec u9, Area).
const X = (v: number) => ((Math.min(270, Math.max(130, v)) - 130) / 140) * 350;
const Y = (v: number) => 124 - Math.exp(-0.5 * ((v - 200) / 22) ** 2) * 92;
export function curveGeometry(score: number, potential: number) {
  const s = Math.min(270, Math.max(130, score));
  const line: string[] = [];
  for (let v = 130; v <= 270; v += 2) line.push(`${X(v).toFixed(1)},${Y(v).toFixed(1)}`);
  const fill: string[] = [];
  for (let v = 130; v < s; v += 1) fill.push(`${X(v).toFixed(1)},${Y(v).toFixed(1)}`);
  fill.push(`${X(s).toFixed(1)},${Y(s).toFixed(1)}`);
  return {
    curve: `M${line.join(' L')}`,
    area: `M0,124 L${fill.join(' L')} L${X(s).toFixed(1)},124 Z`,
    youX: X(s), youY: Y(s), potX: Math.min(340, X(potential)),
  };
}
export function historyGeometry(scores: number[]) {
  const lo = Math.min(195, ...scores) - 4;
  const hi = Math.max(205, ...scores) + 4;
  const y = (v: number) => 76 - ((v - lo) / (hi - lo)) * 58;
  const x = (i: number) => (scores.length === 1 ? 175 : 16 + (i * 318) / (scores.length - 1));
  return { avgY: y(200), points: scores.map((v, i) => ({ x: x(i), y: y(v), value: v })) };
}
```
