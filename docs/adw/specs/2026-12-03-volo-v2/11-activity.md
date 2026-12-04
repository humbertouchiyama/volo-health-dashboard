```yaml
unit: u11
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 11
after: [u4, u7, u9, u10]
verify: bash -c 'f=src/features/activity/components/__tests__/activity-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/activity src/shared/health src/shared/health-blocked src/shared/labs src/shared/visual src/features/connect && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (artboard `Move.dc.html` + `png/Move.png`; `StateHealth.dc.html` / `StateNoHC.dc.html` only as guards)

# u11: Activity screen

## Handoff decisions

- Q7 — The 12 units build strictly one after another (`after` edges) (decided).

## Answers

- **Q1:** workouts, distance and VO2 max are read; resting heart rate and Zone 2 are derived from heart rate. This screen shows workouts, distance, resting HR and Zone 2. `Move.dc.html` draws no VO2 max, so none is shown here.
- **Q3:** "Log session" is drawn as designed and does nothing.

## Problem

After u7 the Activity tab draws the blocked views (access denied, Health Connect missing) and otherwise u2's placeholder. There is no Activity screen: no weekly plan, no Steps/Heart/Sleep charts, no sessions.

## Change

New feature `src/features/activity/`; the route `src/app/(tabs)/activity.tsx` renders `<HealthGate><ActivityScreen /></HealthGate>` and nothing else. u7's `HealthGate` alone owns checking, denied, not installed and access errors. Top to bottom, in one scroll view:

1. Title "Activity" and the source line (link to Connect).
2. "THIS WEEK'S PLAN": 7 day letters ending today; rows Zone 2 cardio, Strength, Intervals.
3. Tabs Steps / Heart / Sleep (local `useState`, default Steps): kicker, big value, link label, sub line, chart.
4. "SESSIONS" with "Log session", the workouts of the window, newest first.
5. Footer, exact: "Plans are suggestions linked to your scores, not medical advice. Check with your doctor before changing how hard you train."

`Move.dc.html` is the truth for sizes, colours, spacing and SVG geometry; `Move.png` lacks the loop-generated SVG labels (day letters, "GOAL 8K").

Approach (chosen): one pure `buildActivityView(input)` holds every rule; components only draw. Rejected: rules inside components (not testable without rendering SVG).

## Data and rules

Reads: u4's `useHealthWeek(age, { enabled })` (`src/shared/health/use-health-week.ts`, key `['health', 'week', age]`, the entry Today uses); `getAccess()` under the key `['health', 'granted']` for the granted types; u6's `LabsSnapshot` via `useLabsRepository` under `LABS_QUERY_KEY` (same cache entry as u8, shaped with `select`, `retry: false`). A snapshot with `source: 'cache'` (either `reason`) is used exactly like `network`; this screen draws no offline notice. `age` = `report.profile.chronologicalAge`, the same argument Today passes, so Zone 2 "95 / 150" agrees on both tabs. Labs pending: the week read is disabled (screen `loading`). Labs failed (`LabsError`, nothing cached): `age = null` and `targets: null`.

Window = `data.days`, 7 local days ending `data.today`. `HealthWeekResult` `ok` and `empty` both carry that week (`empty`: 7 dated days of `null` values). `permissionDenied` means nothing is granted, which the gate normally catches first; if it reaches the screen (access revoked in between) it is the `error` state, and "Try again" resets `['health']` so the gate re-reads access.

Targets from u6: `plan.items` (name, area ids, goal), `plan.stepGoal`, `plan.restingHrReference`, `plan.metricLinks`; area names from `report.areas`; area tone from u8's status for the latest score.

Focus and foreground: on tab focus (`useFocusEffect`) and on `AppState` `active`, call `queryClient.refetchQueries` for `HEALTH_WEEK_KEY`, `['health', 'granted']` and `LABS_QUERY_KEY` (disabled queries are skipped). Data already on screen stays while refetching and after a failed refetch.

- **Plan row.** "FOR " + area names uppercased, joined " · ". Tone: `poor` if any area is Poor, else `marginal` if any is Marginal, else `muted`. Zone 2: done = sum of the non-null daily `zone2Minutes`, day filled at 10 min or more, goal `/ 150 min`; all seven `null` (no heart-rate grant or no samples) gives "—" and no filled day. Strength / Intervals ("—" without the `workouts` grant): done = workouts of kind `strength` / `interval`, day filled with one or more, goal `/ 2`, `/ 1`. Today's square (last) always has the ring.
- **Steps.** "STEPS TODAY", today's count, "of 8,000", link label (muted), "7-day average 8,319 · 4 of 7 days over goal". Average and denominator count only days with data; "over" is strictly greater. Scale top = max(14000, largest value, goal). Goal line label "GOAL 8K".
- **Heart.** "RESTING HEART RATE", today's `heart.restingBpm` (bars `heart.lowBpm` to `heart.highBpm`, `heart: null` draws nothing), "bpm", link label, "Bars show daily low to high · dot is resting · dashed line 60" (no reference value: "Bars show daily low to high · dot is resting"). Domain 40–180, values clamped; dashed reference line with no label (owner change 2026-12-04).
- **Sleep.** "SLEEP LAST NIGHT", session end − start as `h:mm`, "h", link label, "Deep 1:35 · REM 1:35 · Light 3:27 · Awake 0:35". Hypnogram rows AWAKE, REM, LIGHT, DEEP; segment x is the fraction of the session; axis = start, midpoint, end as local `HH:MM`. `unknown` stages draw nothing and are not counted.
- **Link labels** from `metricLinks[metric]`: no areas → "NOT YET TIED TO A SCORE" (muted); else "LINKED TO " + area names uppercased, joined " · " (accent). Design: steps none, heart Heart · Lung, sleep Brain.
- **Session row.** Day: "TODAY", else 3-letter weekday uppercased, from the workout's `date` (local day of `start`) against `today`. Name: title, else Run / Ride / Walk / Hike / Swim / Strength / Intervals / Yoga / Workout. Meta: the first three present of `5.2 km`, `31 min`, `6 exercises`, `avg 138 bpm`, `22 min in zone` (zone only when `zone2Minutes` is above 0); the exercise count is `exerciseCount`, joined " · ". Tag: first area of the Strength target for `strength`, of Intervals for `interval`, else of Zone 2 when zone minutes are above 0, else no tag. Tag colour is the area's tone; `muted` tags use `#A3A5AC`.
- **Source line.** Green dot, `HEALTH CONNECT` (iOS: `APPLE HEALTH`) + " · SYNCED " + `JUST NOW` (under 1 min) / `n MIN AGO` (under 60) / `n H AGO` + " ›", from the week query's `dataUpdatedAt`. Press → `router.push('/connect')`.
- **Missing value** is `null`: big value "—", no bar or dot for that day (never a zero bar).

## Screen state (D3)

Access states (`checking`, denied, not installed or update required, access error) belong to `HealthGate`; u11 adds no mapping of them. Inside it: `loading` (title + placeholder blocks, testID `activity-loading`) · `error` (`permissionDenied`, or the week read threw with nothing on screen: `HealthSourceError` message, else fixed copy; "Try again") · `empty` (u4 `empty`: same layout with "—", empty charts, "No sessions in the last 7 days") · `ready`.

## Acceptance criteria

- **AC 1** With design data the plan shows letters F S S M T W T, Zone 2 `95` `/ 150 min` with days 1, 3, 7 filled, Strength `1` `/ 2` with day 5, Intervals `0` `/ 1`, and the three FOR lines; only Zone 2's is in the Poor colour.
- **AC 2** Steps is the default tab and shows `6,482`, "of 8,000", the sub line above, seven bars and "NOT YET TIED TO A SCORE".
- **AC 3** Heart shows `56` bpm, "LINKED TO HEART · LUNG", its sub, seven range bars with resting dots.
- **AC 4** Sleep shows `7:12`, "LINKED TO BRAIN", the breakdown line, axis `22:48` `02:24` `06:00`.
- **AC 5** Sessions list day, name, meta and tag as in `Move.dc.html`, newest first; a run with distance shows `5.2 km · 31 min · avg 138 bpm`.
- **AC 6** The source line names the platform's health store and a press pushes `/connect`.
- **AC 7** Missing steps, resting HR or sleep show "—" with no bar, no `NaN`, no crash. A `FakeSource` `empty` result renders its own week: its 7 day letters, "—" for steps, resting HR, sleep and Zone 2, and "No sessions in the last 7 days".
- **AC 8** `getWeek` answering `permissionDenied` while the gate saw access shows the error view; "Try again" re-reads access and week.
- **AC 9** With `zone2Minutes: null` (no heart-rate grant), Zone 2 shows "—" (never `0`), no filled day, no "in zone" meta. Without the `workouts` grant, Strength and Intervals show "—".
- **AC 10** `getWeek` is called with `{ age: report.profile.chronologicalAge }` (37 in the fixture), for a `network` and a `cache` snapshot; not called while labs is pending; called with `{ age: null }` when labs failed.
- **AC 11** `targets: null` hides the plan rows ("Plan unavailable right now"), the step goal text, goal line and over-goal count, the reference line, every link label and session tag; health values stay.
- **AC 12** Loading and error render their own view (raw error text never shown; "Try again" refetches). Denied and not-installed show u7's blocked view through the route.
- **AC 13** Tab focus and app foreground each refetch both the health and the labs read.
- **AC 14** Date-only vs timestamp, under `TZ=America/Sao_Paulo` and `TZ=Pacific/Auckland`: day letters from `days[].date` do not shift; a workout starting 23:50 local the day before `today` is not "TODAY"; sleep 22:48 → 06:00 on 2→3 Dec shows axis `22:48` `02:24` `06:00`; sleep 26→27 Sep 2026 22:48 → 06:00 shows `6:12` with midpoint `01:54` in Auckland (DST starts) and `7:12`, `02:24` in Sao Paulo.
- **AC 15** "Log session" is a button with no action; the footer copy is exact.
- **AC 16** The route only composes gate and screen; nothing under `features/activity` imports another feature or a health library, and nothing logs or stores data.
- **AC 17** Visual state `activity` resolves to route `/activity` on the ready fake with the design clock.

## Trap domains (build.md §11)

- **Health data:** read only through the shared repository. A partly denied or partly empty read (Health Connect keeps about 30 days; HealthKit hides denial) lands in `empty` or "—", never an error and never a fabricated 0 for a type not granted. No new permission.
- **Storage:** nothing written. Health values live only in the in-memory query cache.
- **Logging:** no `console.` calls; workout titles and values never go into error messages.
- **Date/TZ:** day keys are local `YYYY-MM-DD`; use `toLocalDate`, `parseLocalDate`, `addDays`, `weekday` from the moved `local-date.ts`; never `new Date('YYYY-MM-DD')` or `toISOString().slice(0, 10)`. Instants (workout and sleep start/end) are ISO strings shown in local time. A workout belongs to the local day it starts; durations are instant differences (DST safe).
- **Sync/retry:** no upload or queue. `retry: false`; refetch on "Try again", focus and foreground, all idempotent reads.
- **Permissions config:** `app.json` untouched.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | activity | 0,0,780,200 | Move.png | baseline | The title Activity and a green-dot Health Connect synced line (the time reads just now or minutes, not necessarily 8). |
| V2 | activity | 0,230,780,500 | Move.png | baseline | The weekly plan shows three rows with day squares and 95 of 150, 1 of 2, 0 of 1. |
| V3 | activity | 0,770,780,600 | Move.png | baseline | Steps tab shows 6,482 over seven bars with a dashed goal line; day letters and GOAL 8K appear though the design image lacks them. |
| V4 | activity | 0,1410,780,118 | Move.png | baseline | The Sessions heading with Log session sits just above the tab bar. |
| G1 | activity-denied | 0,0,780,1688 | base | baseline | The access-off Activity view is unchanged. |
| G2 | activity-nohc | 0,0,780,1688 | base | baseline | The Health Connect missing view is unchanged. |

References are in `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/`. Heart and Sleep tabs have no PNG; tests and `Move.dc.html` cover them.

## Implementation

> **Executed by:** /adw:build §3.1 implementer. Use superpowers:test-driven-development.

**Goal:** the Activity tab with access granted. **Tech Stack:** Expo SDK 58, TypeScript, TanStack Query, `react-native-svg` 15.16.0 (`Svg, Rect, Line, Circle, Text`), `router` and `useFocusEffect` from `expo-router`, `AppState` from `react-native`. Names in landed u1/u4/u6/u7/u8 code win over those quoted here.

### Interfaces (in `hooks/use-activity.ts`)

`HealthWeek`, `HealthDataType`, `SleepSession` are u4's types.

```ts
export type Tone = 'poor' | 'marginal' | 'muted';
export type PlanTargets = {
  stepsGoal: number; restingReference: number;
  plan: { id: 'zone2' | 'strength' | 'intervals'; name: string; goal: number; areas: { name: string; tone: Tone }[] }[];
  metricLinks: Record<'steps' | 'heart' | 'sleep', string[]>; // area names
};
export type ActivityInput = { week: HealthWeek; granted: HealthDataType[]; targets: PlanTargets | null };
type Metric = { kicker: string; big: string; unit: string; link: string; linked: boolean; sub: string };
export type ActivityView = {
  letters: string[];
  plan: { id: string; name: string; forLabel: string; tone: Tone; filled: boolean[]; done: string; goal: string }[] | null;
  steps: Metric & { values: (number | null)[]; goal: number | null };
  heart: Metric & { days: { low: number | null; high: number | null; resting: number | null }[]; reference: number | null };
  sleep: Metric & { segments: { row: 'awake' | 'rem' | 'light' | 'deep'; from: number; to: number }[]; axis: [string, string, string] | null };
  sessions: { id: string; day: string; name: string; meta: string; tag: string | null; tone: Tone }[];
};
export function buildActivityView(input: ActivityInput): ActivityView;
export type ActivityState =
  | { status: 'loading' }
  | { status: 'error'; message: string; retry(): void }
  | { status: 'empty' | 'ready'; view: ActivityView; syncedAt: number };
export function useActivity(): ActivityState;
```

Unknown values: `sleep.big` "—", `sleep.sub` "No sleep recorded last night", `axis` null; a session with no staged time has sub "No stage detail from your device". Steps with no data in any day: sub "No steps in the last 7 days". Without targets: steps `unit` "", every `link` "" and `linked` false.

### Tasks

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | read only: `src/shared/health/{health-repository,types,fake-source,use-health-week}.ts`, `src/shared/health-blocked/{blocked-view.tsx,use-health-access.ts}`, `src/shared/labs/{types,labs-context,labs-repository,fixtures}.ts`, `src/shared/scores/score-status.ts`, `src/features/today/hooks/use-today.ts`, `src/shared/visual/scenario.ts`, `src/app/(tabs)/activity.tsx`, `.maestro/visual/activity-denied.yaml` | Note how u8 caches the snapshot and passes `age`, and the scenario flag keys. Render nothing yet except the G1/G2 base (below). | `ls src/shared/health src/shared/health-blocked src/shared/labs` |
| 2 | create `src/features/activity/components/__tests__/activity-screen.test.tsx` | Failing `buildActivityView` tests: AC 1–5 on `FakeSource` ready `getWeek({ age: 37 })` `data` plus the targets below; AC 7 (`FakeSource` `empty` data: every `big` "—", Zone 2 `done` "—", `sessions` empty, no "NaN" with the v1 NaN replacer); AC 9; AC 11; AC 14 cases built with local `new Date(y, m, d, h, min).toISOString()`, expecting by `process.env.TZ` for the 26→27 Sep case (skip that one case under other zones). | `CI=1 npx jest src/features/activity` fails: module not found |
| 3 | create `src/features/activity/hooks/use-activity.ts` | Types, `buildActivityView` per "Data and rules". Thousands separator by regex, no `Intl`; dates only via `local-date.ts`. | same command: builder tests pass |
| 4 | same test file | Failing screen tests with real providers over u4 `FakeSource` and u6's fake repository (overrides via `Object.assign`, as u7 block A); mock `expo-router` (`router.push`, `useFocusEffect` capturing its callback). Tabs show `6,482` / `56` / `7:12`; source line pushes `/connect`; unresolved read shows `activity-loading`; rejected read `MARKER` shows "Something went wrong while reading your data. Nothing was changed. Try again.", no MARKER, retry reads again; AC 7 `new FakeSource({ scenario: 'empty' })` shows "No sessions in the last 7 days" and 7 day letters; AC 8 stub `getAccess` granted, `getWeek` `permissionDenied` once then `ok`; AC 10 `jest.fn` on `getWeek` for the three labs cases; AC 12 route component with `permissionDenied` and `notInstalled` fakes shows u7's titles; AC 13 run the focus callback, then emit `AppState` `active`, each time both read counts grow; AC 15. | same command: screen tests fail |
| 5 | `hooks/use-activity.ts` | `useActivity`: labs query (`LABS_QUERY_KEY`, `select` to `PlanTargets` and age); `useHealthWeek(age, { enabled: labs settled })`; granted-types query; `ok` and `empty` build the view from `data`, `permissionDenied` is `error` with `resetQueries(['health'])` as retry; focus and `AppState` refetch (remove the listener on unmount); data wins over a refetch error; `syncedAt` = week query `dataUpdatedAt`. | `npx tsc --noEmit` clean |
| 6 | create `components/week-plan.tsx` | `WeekPlan({ letters, rows })`: header, 12x12 squares radius 2 gap 4, filled `#EDEDEF`, empty `#1F2024`, last has 1px `#8B8D94` ring; right column 62 wide. `rows` null → "Plan unavailable right now". | `npx tsc --noEmit` clean |
| 7 | create `components/metric-chart.tsx` | `MetricSection({ view })`: tablist (`accessibilityRole="tab"`, selected state, violet underline), headline block, then steps bars / heart ranges / hypnogram with the geometry and colours of `Move.dc.html` lines 59–83 and 112–136, 350-wide `viewBox` scaled to the container. | `npx tsc --noEmit` clean |
| 8 | create `components/session-list.tsx` | `SessionList({ rows })`: heading, "Log session" button with no effect, rows, empty text. | `npx tsc --noEmit` clean |
| 9 | create `components/activity-screen.tsx`; modify `src/app/(tabs)/activity.tsx` | `ActivityScreen` switches on every status (explicit `ReactElement` return); top safe-area inset; u2 colours and fonts. Route: `export default function ActivityRoute() { return <HealthGate><ActivityScreen /></HealthGate>; }`, replacing u7's wrapped placeholder. | `CI=1 npx jest src/features/activity` all pass |
| 10 | `src/shared/visual/scenario.ts`, `src/shared/visual/__tests__/scenario.test.ts`, create `.maestro/visual/activity.yaml` | Test first (AC 17): `resolveScenario('activity', true)` has route `/activity`, online network, `health` unset or `ready`, `labs` unset or `live`; with it active, `FakeSource` `getWeek` is `ok` with `data.today` `2026-12-03`. Add the `activity` entry in the landed flag shape (ready fake, u4 `DESIGN_NOW` clock). Flow copies `activity-denied.yaml`, links `healthdashboard://visual/activity`, waits for "SESSIONS". | `CI=1 npx jest src/shared/visual` passes |
| 11 | none | AC 14 under both zones. | `TZ=America/Sao_Paulo CI=1 npx jest src/features/activity` and `TZ=Pacific/Auckland CI=1 npx jest src/features/activity` pass |
| 12 | none | Visual loop for V1–V4, G1, G2. | `bash scripts/visual/render.sh activity activity-denied activity-nohc` exits 0, then the §23 compare |
| 13 | all above | Profile gates 1–4 and the `verify:` line; commit. | `CI=1 npx jest && npx tsc --noEmit && npx expo lint` pass; then `git commit -m "feat: add Activity screen"` |

Base renders for G1/G2 are taken before the first code edit (adw-build §3.2a step 0).

### Design input for task 2

- week: `FakeSource` ready (u4 AC 10): Zone 2 `33 0 40 0 0 0 22`, ride today, strength Tue, run Sun.
- targets: stepsGoal 8000, restingReference 60; Zone 2 cardio 150 (Liver poor, Metabolic muted); Strength 2 (Longevity muted, Metabolic muted); Intervals 1 (Heart muted, Lung muted); metricLinks steps `[]`, heart `['Heart', 'Lung']`, sleep `['Brain']`.
- expected metas: `45 min · avg 132 bpm · 22 min in zone`, `50 min · 6 exercises`, `5.2 km · 31 min · avg 138 bpm`; tags LIVER, LONGEVITY, LIVER.
