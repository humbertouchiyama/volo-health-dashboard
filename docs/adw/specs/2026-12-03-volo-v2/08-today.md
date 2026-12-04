```yaml
unit: u8
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 8
after: [u4, u6, u7]
verify: bash -c 'for f in src/features/today/components/__tests__/today-screen.test.tsx src/shared/scores/__tests__/score-status.test.ts src/features/today/components/__tests__/today-route.test.tsx src/shared/visual/__tests__/today-scenarios.test.ts .maestro/visual/today.yaml .maestro/visual/today-loading.yaml .maestro/visual/today-offline.yaml; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; if git grep --untracked -nE "console\.|AsyncStorage|react-native-health-connect|healthkit|HealthKit|expo-sqlite|expo-secure-store|SecureStore|(^|[^A-Za-z0-9_])fetch\(|features/(connect|scores|activity|labs|bio-age)" -- src/features/today src/shared/scores ":(exclude,glob)**/__tests__/**"; then echo "VERIFY boundary"; exit 1; fi; CI=1 npx jest src/features/today src/shared/scores src/shared/health src/shared/labs src/shared/visual src/shared/ui && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (Today.dc.html + png/Today.png; StateScores = Loading; StateOffline -> StateScores kind=offline + png/StateOffline.png)

# u8: Today, with Loading and Offline

## Approved answers

- **Q1:** Today shows Zone 2 and resting heart rate (derived from heart rate by u4). Today asks for no permission itself.
- **Q3:** the profile button "LM" is drawn as designed, with no action.
- Decided: no "Sharpen your scores" card; name, initials, plan targets and area texts come from the fake API; Radar is used only by Today.

## Problem

After u7 the Today tab is still an empty view. It is the app's first screen: it must join blood test
scores (labs API, u6) with today's activity (health data, u4) and keep working while loading,
offline, or with health access missing.

## Change

- `src/shared/scores/score-status.ts`: pure score rules (status color, percentile, delta), reused by u9 to u12.
- `src/features/today/`: `use-today.ts` (the one place that reads u4/u6 and builds a view model),
  `today-screen.tsx`, `score-map.tsx`, `today-activity.tsx`, `today-states.tsx`.
- `src/app/(tabs)/index.tsx` renders `<TodayScreen />`.
- Visual states `today`, `today-loading`, `today-offline`.

### Approaches

1. **One view model, pure view (chosen).** `useToday` maps upstream types to `TodayModel`; `TodayView` is a pure function of `TodayState`. Tests need no providers for the view; upstream shapes touch one file.
2. Components query the repositories themselves. Rejected: three loading paths on one screen, boolean state (D3).
3. Persist a Today snapshot for offline. Rejected: a second store of health data for no design need.

### Non-goals

No Scores, Area or VOLO Age screens (u9, u10). No permission request, blocked view (u7), new dependency,
`app.json` or `package.json` edit, theme change beyond reading u2's tokens, or health-data persistence.

## Interfaces

u4 and u6 specs are the contract (`useHealthWeek`, `HealthWeek`, `useLabsRepository`, `LABS_QUERY_KEY`, `LabsReport`,
`LabsSnapshot`, `FIXTURE`); u8 adds nothing to them. u1 owns the scenario switch, u2 `Fonts`, `StatusColors`, `useColors`.

```ts
// src/shared/scores/score-status.ts
export type { AreaId, ScoreStatus } from '@/shared/labs/types';
export const STATUS_COLOR: Record<ScoreStatus, string>;     // u2's StatusColors
export function percentileForAge(score: number, mean?: number, sd?: number): number; // 200, 22; clamped 1..99
export function ordinal(n: number): string;                 // 1ST 2ND 3RD 11TH 12TH 13TH 22ND
export function scoreChange(now: number, previous: number): { change: number; label: string; color: string };
  // label '▲ 4' | '▼ 11' | '— 0'; color #3DBE7A | #FF8A73 | #8B8D94

// src/features/today/hooks/use-today.ts
export type TodayActivity = {   // null = no value; 0 is a value
  steps: number|null; zone2Today: number|null; zone2Week: number|null; sleepMinutes: number|null; restingBpm: number|null;
};
export type TodayModel = { date: string; report: LabsReport; activity: TodayActivity };
export type TodayState =
  | { status: 'loading' }
  | { status: 'empty'; retry(): void }
  | { status: 'error'; retry(): void }
  | { status: 'offline'; model: TodayModel; savedAt: string; activityReadAt: string|null; retry(): void } // ISO instants
  | { status: 'ready'; model: TodayModel };
export function toActivity(result: HealthWeekResult | undefined): TodayActivity;
export function useToday(): TodayState;
// today-screen.tsx exports TodayScreen() and TodayView({ state }: { state: TodayState })
```

**Reads.** Labs: `useQuery({ queryKey: LABS_QUERY_KEY, queryFn: () => repository.getReport(), retry: false })`; the query data
is the raw `LabsSnapshot` (u9 to u12 share the entry); mapping happens after the query, never in `queryFn`.
Health: `useHealthWeek(report?.profile.chronologicalAge ?? null, { enabled: labs query settled })`, u4's key `['health','week',age]`.
While labs is pending the health read does not run; if labs failed it runs with `null` and the screen shows `error`.

**Activity mapping** (`day` = last of `data.days`): `steps` = `day.steps`; `zone2Today` = `day.zone2Minutes`; `zone2Week` = sum of
the non-null `zone2Minutes`, `null` when all are null; `sleepMinutes` = `data.sleep?.minutes`; `restingBpm` = `day.heart?.restingBpm`.
`status: 'empty'` maps its `data` the same way; `permissionDenied`, pending and error give all `null`.

**Labs mapping.** Test dates = `drawnOn` of the last two `tests`; an area's score and previous = last two of `scores`; its color =
`STATUS_COLOR[area.status]` (no thresholds here); percentile uses `peerGroup.mean` and `sd`; radar order = `areas` order, labels = `shortName`; movers = `summary.moved` in order
with its `why`; goals = `plan.stepGoal`, `plan.sleepGoalMinutes`, and the `zone2` item's `goal`; coaching = `summary.coaching`
(minutes computed only when `planItem` is `zone2`, else `reason` alone). With one test there is no previous polygon, delta, legend entry or mover list.

State rules (D3): the labs read alone decides the screen state. No data and pending -> `loading`. `source: 'network'` -> `ready`.
`source: 'cache', reason: 'offline'` -> `offline`. `reason: 'server'` (the device is online, the labs server answered non-2xx and
u6 served the last good report) -> `ready` with that report and no banner. No tests -> `empty`. Failure with no data
(offline, server or invalid) -> `error`. Data kept from an earlier success wins over a refetch error. The health read never changes
the screen state, so Today has no `permissionDenied` variant; the blocked view lives on the Activity tab (u7).
`retry` refetches labs, and health once labs is settled. A tab focus does the same with `cancelRefetch: false`.

## Screen content (sizes and spacing: copy the .dc.html; 1 CSS px = 1 dp)

- **Header:** "VOLO" with a small "TM"; a 32 dp ring button with the initials, 44 dp target, labelled "Profile and settings", no action.
- **Intro:** `Thu 3 Dec · Test of 18 Nov` (uppercased by style), "Welcome back, Luke.", the headline in muted color.
- **Score map** (380x360, SVG viewBox `-10 0 380 360`, center 180,180): `r(score) = 18 + (score-120)/160*122`; angle `i` = `-90° + i*45°`.
  Rings for 130..270 step 10, the 200 ring `#5C5F68` 1.2 dashed "4 3", others `#17181B`; 8 spokes to r=140; previous polygon dashed `#6E7078`;
  current polygon `#EDEDEF` stroke, `#7B6CF6` fill 0.14; nodes, labels (`shortName`: `LONGEVITY HEART LUNG BRAIN INFLAM. METABOLIC KIDNEY LIVER`, r=150,
  anchor/offset formulas as in the .dc.html), "AVG 200" at 214,100; center disc r=44 with `AGE`, `34.6`, `−2.4 Y` (U+2212; green below 0, red above, muted `0.0 Y`).
  PNG omits the loop-drawn labels and scores: **the .dc.html is truth there.**
- **Selection:** the lowest score is selected first (Liver). Selected: node r=6 filled, spoke in its color 1.5, label `#EDEDEF`, score 18; others r=4 hollow, opacity 0.55, score 16.
  Each area is a 72x72 dp transparent button centred at r=122 on its angle, label `Liver, 181, Poor, down 11 since August`
  (`unchanged since August` at 0; month from `previousTestDate`), with `selected` state. The center button (88 dp) is labelled
  `VOLO Age 34.6, 2.4 years younger than your age. Open VOLO Age` (`older` when positive).
- **Selected panel:** left bar in status color; name, score, `POOR`; `▼ 11 SINCE AUG` (`NO CHANGE SINCE AUG` at 0) `· 19TH PERCENTILE FOR AGE`; "Open" link.
- **Legend:** `18 NOV`, `12 AUG`, `PEER AVG`.
- **Moved since last test:** `summary.moved`; row = name, why, 56x24 sparkline (`x = i*step+2`, `step = 54/(n-1)`; `y = 20 - (v-min)/((max-min)||1)*16`), score, `▼ 11`. Empty list: section hidden.
- **Today:** heading + "Activity" link; STEPS `6,482` / `of 8,000`; ZONE 2 `22 min` / `95 / 150 wk` (bar = week/target, `#FF8A73`); SLEEP `7:12` / `RHR 56 bpm` (bar = minutes/target). Bars cap at 100%.
- **Coaching:** area tag, then `55 min of Zone 2 left this week. <reason>`; remaining = `max(target - week, 0)`; at 0 `Zone 2 target met this week. <reason>`; week `null` -> reason only.
  A `null` Zone 2 value is `—` (`— min`, `— / 150 wk`, empty bar), never 0.
- **Disclaimer** (exact): "Estimates from models in development. Not a diagnosis; review results with your doctor."
- **Loading:** StateScores skeleton under the header, label "Loading your scores", opacity pulse 1 to 0.45 over 1.6 s, still when reduce motion is on.
- **Offline:** amber banner "Offline · showing what was saved at 07:40" + "Retry"; header; intro; "Scores come from your last test, so they're current. Today's activity may be behind.";
  three muted stats with `AS OF 07:40` (`2,140`, `0 min`, `7:12`); "AVAILABLE OFFLINE": "All scores, VOLO™ Age and lab results", "Your weekly plan", "Booking and sharing need a connection". No map, no disclaimer (as drawn).
- **Empty / error:** header plus one line ("No test results yet." / "Could not load your results.") and a "Try again" button.
- **Navigation:** center -> `/age`; "Open" and mover rows -> `/area/<id>`; "Activity", stats and coaching -> `/activity`.

## Acceptance criteria

- **AC 1** `STATUS_COLOR` holds u2's five colors; `scoreChange` gives `▲ 4`, `▼ 11`, `— 0` with their colors.
- **AC 2** Percentiles: 181 -> 19, 200 -> 50, 245 -> 98; `ordinal` covers 1, 2, 3, 11, 12, 13, 22, 23.
- **AC 3** `useToday` calls `getWeek` with `{ age: 37 }` (the report's `chronologicalAge`), never while labs is pending, and with `{ age: null }` when labs fails.
- **AC 4** Ready view (`FIXTURE`) shows the header, intro, age, panel, legend, movers Liver then Kidney, three stats, coaching and disclaimer texts above; no "Sharpen your scores".
- **AC 5** Pressing the Brain area button changes the panel to `Brain 245 EXCELLENT`; only that button is selected.
- **AC 6** Center, "Open", a mover row, stats, coaching and "Activity" push the routes above, with the selected or row area id.
- **AC 7** All-null activity shows `—` for each value, `RHR —`, `— / 150 wk`, empty bars, reason-only coaching; no `NaN` in the tree. Zero steps or zero Zone 2 shows `0`.
- **AC 8** Partial grant (steps and sleep, no heart rate): steps and sleep show; Zone 2 shows `—` and `— / 150 wk`, never 0; `RHR —`.
- **AC 9** `useToday` stays `ready` with null activity when `getWeek` answers `permissionDenied` or throws (`HealthSourceError` or other); `requestAccess` is never called.
- **AC 10** Loading state renders the skeleton and no score or health text.
- **AC 11** `cache`/`offline` -> `offline`; `cache`/`server` -> `ready`, no banner; failure without data -> `error`; `tests: []` -> `empty`.
- **AC 12** Offline view renders the offline texts and `savedAt` as local `HH:MM`; a `savedAt` on a day before `model.date` (the health read date) reads `2 Dec 07:40`, and this holds whatever the device date is. `activityReadAt` drives `AS OF`; when null the line is absent. Retry calls `retry` once.
- **AC 13** `empty` and `error` render their line; "Try again" calls `retry`; no raw error text appears.
- **AC 14** Test dates render without shifting a day under `TZ=America/Sao_Paulo` and `TZ=Pacific/Auckland`.
- **AC 15** The header `verify:` boundary grep finds nothing; the route `app/(tabs)/index` renders `TodayScreen` (route test).
- **AC 16** The scenarios `today`, `today-loading`, `today-offline` carry the flags of step 11 (scenario test) and render by their flows.

## Edge and trap domains (build.md §11)

- **Health data:** read only through u4's repository. `null` (denied, partial grant, hidden iOS denial, no data, short Health Connect history) renders `—`, never 0. Real data partial: each field is independent.
- **Storage:** u8 persists nothing. Health values live only in the in-memory query cache. The offline cache is u6's and holds labs; u8 adds no health data to it.
- **Logging:** none. Error views use fixed copy.
- **Date/TZ:** `drawnOn` is date-only: format with `parseLocalDate`/`formatDayMonth`/`weekday` from `src/shared/health/local-date.ts`, never `new Date(string)`. `savedAt`/`activityReadAt` are instants: local `getHours`/`getMinutes`. Header date and the "earlier day" reference = `HealthWeek.today`; the device date only when there is no health data. u4's fake clock fixes 3 Dec 2026. `readAt` is the AS OF instant (`earlyMorning` = 07:40). No `Intl`.
- **Sync/retry:** reads only, `retry: false`; Retry is user-driven and idempotent. No queue.
- **Permissions config:** untouched.
- **Routes not yet built:** `/age` and `/area/[id]` arrive with u9/u10; cast with `as Href` so typed routes do not fail `tsc` in between. Until then they show the unmatched screen.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | today | 0,0,780,410 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Today.png | baseline | Wordmark, LM ring, the date line and the two-tone welcome text. |
| V2 | today | 0,410,780,696 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Today.png | baseline | The radar with eight labelled areas, Liver selected in coral and age 34.6 in the centre; labels follow Today.dc.html. |
| V3 | today | 0,1106,780,224 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Today.png | baseline | The Liver panel reads 181 POOR with Open, above the three-item legend. |
| V4 | today | 0,1340,780,188 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/Today.png | baseline | Moved since last test heading and the Liver row with sparkline, 181 and a down 11. |
| V5 | today-loading | 0,0,780,1528 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/StateScores.png | baseline | Header over grey skeleton bars and empty rings. |
| V6 | today-offline | 0,0,780,1528 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/StateOffline.png | baseline | Amber offline banner saved at 07:40, welcome text, three muted stats and the offline list. |
| G1 | shell-today | 0,1528,780,160 | base | baseline | The four-tab bar is unchanged, Today still marked. |

Crops measured on the 780x1688 PNGs. Content below the first viewport (second mover, Today block, disclaimer) is not rendered; AC 4 covers it.

## Implementation

Run from the worktree root after profile §4. First read the landed `src/shared/{health,labs,visual,ui}`, `src/constants/theme.ts`
(add no token), `src/app/_layout.tsx`, `.maestro/visual/shell-today.yaml` and profile §23. Landed code wins over a name here.
Expo APIs: https://docs.expo.dev/versions/v58.0.0/ (`sdk/svg`, `sdk/router`). Each step is test-first (superpowers:test-driven-development).

| # | Files | Change | Command / expected |
|---|---|---|---|
| 0 | none | Before any edit: base render of G1 (`shell-today` exists since u2), kept as profile §23 Guard capture says | `bash scripts/visual/render.sh shell-today` |
| 1 | `src/shared/scores/__tests__/score-status.test.ts` | Tests for AC 1 and 2 (block A) | `CI=1 npx jest src/shared/scores` fails: module missing |
| 2 | `src/shared/scores/score-status.ts` | Implement the Interfaces signatures (block B for the percentile) | same command passes |
| 3 | `src/features/today/components/__tests__/today-screen.test.tsx` | `model()` = `{ date: '2026-12-03', report: FIXTURE, activity: { steps: 6482, zone2Today: 22, zone2Week: 95, sleepMinutes: 432, restingBpm: 56 } }`. Mock `expo-router` (`router.push`, `useFocusEffect`). One test per AC 4 to 7, 10, 12, 13, named `AC n …`, through `TodayView` | `CI=1 npx jest src/features/today` fails |
| 4 | `src/features/today/components/score-map.tsx` | `ScoreMap({ areas, selected, onSelect, bioAge, previousMonth, onOpenAge })`, per "Score map" and "Selection"; `bioAge` = last test's `bioAge` minus `calendarAge`; `react-native-svg` drawing, RN `Pressable`s over it | covered by step 8 |
| 5 | `src/features/today/components/today-activity.tsx` | `TodayActivityBlock({ activity, report, onOpen })`: stats grid and coaching row; local helpers for `1,234` (regex), `h:mm`, capped bar ratio, `—` for null | covered by step 8 |
| 6 | `src/features/today/components/today-states.tsx` | `TodayLoading()`, `TodayOffline({ state })`, `TodayMessage({ text, retry })`; skeleton sizes from StateScores.dc.html; pulse with RN `Animated`, skipped when `AccessibilityInfo.isReduceMotionEnabled()` resolves true and stopped on unmount | covered by step 8 |
| 7 | `src/features/today/hooks/use-today.ts` | Per Interfaces: Reads, mappings, State rules; `useFocusEffect` for focus; `activityReadAt` = `data.readAt`, `null` when every activity field is null | AC tests of step 9 |
| 8 | `src/features/today/components/today-screen.tsx` | `TodayView` switches exhaustively on `state.status`; ready = safe-area top, header, `ScrollView` (intro, map, panel, legend, movers, activity, disclaimer); selection in `useState`, default lowest score; `TodayScreen = () => <TodayView state={useToday()} />`; routes as `'/age' as Href`, `` `/area/${id}` as Href ``, `'/activity'` | `CI=1 npx jest src/features/today` view tests pass |
| 9 | same test file as step 3 | `useToday` tests with a `QueryClientProvider`, `LabsRepositoryProvider` (stub returning `LabsSnapshot`s) and `HealthRepositoryProvider` (u4 `FakeSource` or a stub with `jest.fn` `getWeek`, `requestAccess`): AC 3 (`toHaveBeenCalledWith({ age: 37 })`), 8, 9, 11, retry, and a rerender with the system time set to another day for AC 12 | `CI=1 npx jest src/features/today` passes |
| 10 | `src/features/today/components/__tests__/today-route.test.tsx`, `src/app/(tabs)/index.tsx`, `src/shared/ui/__tests__/shell.test.tsx` | Route test (block C), then the route becomes `export default function TodayRoute() { return <TodayScreen />; }`. In the shell test replace the imported Today route with a local stub `() => <TabPlaceholder title="Today" />` (it imports nothing under `features/`) | `CI=1 npx jest src/features/today src/shared/ui` passes |
| 11 | `src/shared/visual/__tests__/today-scenarios.test.ts`, `src/shared/visual/scenario.ts` | Test first: `resolveScenario(name, true)` equals route `/` with flags: `today` `{ network: 'online' }`; `today-loading` `{ network: 'online', labs: 'pending' }`; `today-offline` `{ network: 'offline', labs: 'seeded', health: 'earlyMorning' }`. Add the three entries | `CI=1 npx jest src/shared/visual` passes |
| 12 | `.maestro/visual/{today,today-loading,today-offline}.yaml` | Copy `shell-today.yaml`; open `healthdashboard://visual/<state>`; wait for `Welcome back, Luke.`, the label `Loading your scores`, and `AVAILABLE OFFLINE`; no animation wait on `today-loading` beyond what §23 needs | used by step 15 |
| 13 | none | AC 14 | `TZ=America/Sao_Paulo CI=1 npx jest src/features/today` and the same with `TZ=Pacific/Auckland` pass |
| 14 | none | Gates 1 to 4 | `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"`, then `rm -rf .cache/export` |
| 15 | none | Visual loop (adw-build §3.2a) for V1 to V6 and G1 | `bash scripts/visual/render.sh today today-loading today-offline shell-today` |
| 16 | none | Run the header `verify:`, commit `feat: Today screen with score map, loading and offline states` | exit 0 |

Block A:

```ts
import { ordinal, percentileForAge, scoreChange, STATUS_COLOR } from '../score-status';

test('AC 1 status colors and change labels', () => {
  expect(Object.values(STATUS_COLOR)).toEqual(['#3DBE7A', '#C8EB8A', '#E4E4E7', '#F5B661', '#FF8A73']);
  expect([scoreChange(190, 186), scoreChange(181, 192), scoreChange(204, 204)].map((c) => c.label)).toEqual(['▲ 4', '▼ 11', '— 0']);
});
test('AC 2 percentile and ordinal', () => {
  expect([181, 200, 245].map((s) => percentileForAge(s))).toEqual([19, 50, 98]);
  expect([1, 2, 3, 11, 12, 13, 22, 23].map(ordinal)).toEqual(['1ST', '2ND', '3RD', '11TH', '12TH', '13TH', '22ND', '23RD']);
});
```

Block B:

```ts
// Normal CDF approximation, spec u8 AC 2.
function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}
export const percentileForAge = (score: number, mean = 200, sd = 22) =>
  Math.min(99, Math.max(1, Math.round(50 * (1 + erf((score - mean) / (sd * Math.SQRT2))))));
```

Block C:

```tsx
import { render, screen } from '@testing-library/react-native';

import TodayRoute from '@/app/(tabs)/index';

jest.mock('../today-screen', () => {
  const { Text } = jest.requireActual('react-native');
  return { TodayScreen: () => <Text>today-screen-probe</Text> };
});

test('AC 15 the Today route renders TodayScreen', async () => {
  await render(<TodayRoute />);
  expect(screen.getByText('today-screen-probe')).toBeOnTheScreen();
});
```
