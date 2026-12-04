```yaml
unit: u4
intent: volo-v2
depth: D3
packaging: chain A / sub-PR 4
after: [u3]
verify: bash -c 'f=src/shared/health/__tests__/zone2.test.ts; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/shared/health src/shared/visual && npx tsc --noEmit || exit 1; for g in health-repository health-connect-source fake-source; do grep -q getWeek "src/shared/health/$g.ts" || { echo "VERIFY no getWeek in $g"; exit 1; }; done; if grep -rq getTodaySummary src; then echo "VERIFY getTodaySummary left"; exit 1; fi; [ "$(grep -o "android\.permission\.health\.READ_[A-Z0-9_]*" app.json | LC_ALL=C sort | tr "\n" ,)" = "android.permission.health.READ_DISTANCE,android.permission.health.READ_EXERCISE,android.permission.health.READ_HEART_RATE,android.permission.health.READ_SLEEP,android.permission.health.READ_STEPS,android.permission.health.READ_VO2_MAX," ] || { echo "VERIFY health permissions"; exit 1; }'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ — numbers only, no pixels: `Move.dc.html`
  (steps week, heart low/high/resting, sleep stages, sessions, Zone 2 plan 95/150), `Today.dc.html`
  (STEPS 6,482 · ZONE 2 22 min · SLEEP 7:12 · RHR 56), `Connect.dc.html` (six read types; Android
  import counts 30 days · 11 sessions · 30 days · 27 nights), `StateHealth.dc.html` (denied / not
  installed), `StateScores.dc.html` kind=offline (AS OF 07:40: STEPS 2,140, ZONE 2 0 min, SLEEP 7:12).

Answers:
- **Q1** (owner): read workouts, distance and VO2 max as well; resting heart rate and Zone 2 are
  derived from heart rate (no `READ_RESTING_HEART_RATE`). VO2 max with no data is `null`, never a guess.
- **Q2** (owner): the run builds the dev APK on Pixel_8 itself; this unit changes `app.json`, so it
  rebuilds per `shared.md` §4's volo-v2 exception (u1 D-4 stamp) and checks the permissions there.

Visual scope: none — data layer, `app.json` and a visual-scenario flag; no screen changes. u7, u8,
u11 render this data.

# Health source contract + Android adapter

## Problem

After u3, `src/shared/health/` holds v1's repository: four per-metric calls shaped for v1 screens
that no longer exist. v2 needs one week of activity for Today and Activity, a per-type 30-day count
for the Importing screen (u7), and access status for Connect and the blocked states. u5 (HealthKit)
implements the same contract, so it must be platform-neutral.

## Design

Chosen (superpowers:brainstorming, three options weighed):

- **One deep read, `getWeek`,** plus one shared hook `useHealthWeek` (`src/shared/health/use-health-week.ts`,
  key `['health', 'week', age]`) that Today (u8) and Activity (u11) both call. One permission check,
  one "no data vs denied" rule, one cache entry.
- **Access is separate from data.** `getAccess()` / `requestAccess()` return a `HealthAccess` union
  and never throw for availability. `getWeek` / `getHistoryCount` throw `HealthSourceError` for it.
- **Derivations live in `zone2.ts`, library-free**, so u5 calls the same helpers. Band from age:
  HRmax = 220 − age, Zone 2 = 60–70 % of HRmax. Age is u6's `labs profile.chronologicalAge` (37 in
  the fixture), passed in by the caller; `null` (labs failed) means 40.
- **FakeSource is the design** and reads u1's `getActiveScenario()` on every call (never at
  construction), so a deep-linked visual state picks the health scenario. Default clock Thu 3 Dec
  2026 18:30 local, so days read F S S M T W T as drawn.

Rejected:

- Keep v1's per-metric calls and add more (`getWorkouts`, `getVo2Max`, …): each screen composes 6–8
  calls and re-implements the partial-permission rule; HealthKit doubles the surface.
- Read Health Connect `RestingHeartRate` records: needs a permission Q1 did not grant.
- Zone 2 from a fixed bpm band: wrong for most users; the age input is cheap.
- Zone 2 only inside workouts: Today's "ZONE 2 22 min" is a daily figure; brisk walks count.

## Change

Files in `src/shared/health/` (paths as u3 leaves them) unless noted:

| File | Change |
|---|---|
| `types.ts` | Replace v1 types with the contract below. Keep `HeartRateSample`, `SleepStage`, `RepositoryResult`. |
| `health-repository.ts` | New interface; `HealthSourceError` gains reason `unsupported`. |
| `zone2.ts` (new) | `zone2Band`, `zone2Minutes`, `heartDay`. |
| `use-health-week.ts` (new) | `HEALTH_WEEK_KEY`, `useHealthWeek`. |
| `health-connect-mapper.ts` | Keep `toStepDays`, `toSleepSession`; add samples, workouts, VO2, distance mappers. |
| `health-connect-source.ts` | Rewrite on the new interface; six read permissions. |
| `fake-source.ts` | Rewrite: design numbers, fixed clock, scenarios from `getActiveScenario()`. |
| `src/shared/visual/scenario.ts` | `ScenarioFlags` gains `health?: FakeHealthScenario`. |
| `app.json` | Add `READ_EXERCISE`, `READ_DISTANCE`, `READ_VO2_MAX` to `android.permissions`. |

Unchanged: `local-date.ts`, `create-health-repository.ts`, `repository-context.tsx`.

Contract (platform-neutral; u5, u7, u8, u11 build on these exact names):

```ts
export type HealthDataType = 'steps' | 'heartRate' | 'sleep' | 'workouts' | 'distance' | 'vo2Max';
export type HealthAccess =
  | { status: 'notInstalled' } | { status: 'updateRequired' } | { status: 'unsupported' } // unsupported: iOS, no health store
  | { status: 'denied' } | { status: 'granted'; types: HealthDataType[] };                // ≥ 1 type, contract order
export type Zone2Band = { minBpm: number; maxBpm: number };
export type HeartDay = { lowBpm: number; highBpm: number; restingBpm: number | null };
export type ActivityDay = { date: string; steps: number | null; zone2Minutes: number | null; heart: HeartDay | null };
export type WorkoutKind = 'run' | 'ride' | 'walk' | 'hike' | 'swim' | 'strength' | 'interval' | 'yoga' | 'other';
export type Workout = {
  id: string; kind: WorkoutKind; title: string | null; date: string; start: string; end: string; minutes: number;
  distanceMeters: number | null; avgBpm: number | null; zone2Minutes: number | null; exerciseCount: number | null;
};
export type SleepSession = { start: string; end: string; minutes: number; stages: SleepStage[] };
export type Vo2MaxReading = { value: number; date: string };
export type HealthWeek = {
  today: string; readAt: string; days: ActivityDay[]; sleep: SleepSession | null; workouts: Workout[];
  vo2Max: Vo2MaxReading | null; zone2Band: Zone2Band;
};
export type HealthWeekResult = { status: 'ok' | 'empty'; data: HealthWeek } | { status: 'permissionDenied' };
export type HistoryType = 'steps' | 'workouts' | 'heartRate' | 'sleep' | 'vo2Max';
export interface HealthRepository {
  getAccess(): Promise<HealthAccess>;
  requestAccess(): Promise<HealthAccess>;
  getWeek(options: { age: number | null }): Promise<HealthWeekResult>;
  getHistoryCount(type: HistoryType): Promise<RepositoryResult<number>>; // last 30 local days
  openSettings(): void;
}
// use-health-week.ts
export const HEALTH_WEEK_KEY = ['health', 'week'] as const;
export function useHealthWeek(age: number | null, options?: { enabled?: boolean }): UseQueryResult<HealthWeekResult>;
```

`days`: exactly 7, oldest first, last = `today`. `workouts`: newest first, start inside the window.
`readAt`: ISO instant of the read. On iOS `granted.types` lists the types requested (HealthKit hides
denials) and `denied` means never requested; `unsupported` is iOS-only, `notInstalled` /
`updateRequired` Android-only. `getHistoryCount` counts: steps = days with data, workouts = sessions
(deduped), heartRate = days with samples, sleep = distinct local wake dates, vo2Max = 1 when a reading
exists. Fake health scenarios (`FakeHealthScenario`): `ready` (default), `earlyMorning`, `empty`,
`permissionDenied`, `notInstalled`, `updateRequired`, `error`.

## Acceptance criteria

- **AC 1** `getAccess()` and `requestAccess()` return `notInstalled` / `updateRequired` from SDK status
  without `initialize` or a prompt, never throwing; else `denied` when none of the six reads is granted,
  else `granted` with exactly the granted types in contract order.
- **AC 2** `requestAccess()` requests exactly six read permissions (`Steps`, `HeartRate`,
  `SleepSession`, `ExerciseSession`, `Distance`, `Vo2Max`): no write, no history, no resting HR.
- **AC 3** `getWeek` returns 7 local days ending today; `steps` is `null` on a day with no data
  origin (v1 DST rule kept). The HeartRate read starts at local midnight one day before day 1 (v1).
- **AC 4** `zone2Band(37)` is `{ minBpm: 110, maxBpm: 128 }`; `zone2Band(null)` equals `zone2Band(40)`.
- **AC 5** `zone2Minutes` sums the time between consecutive sorted samples whose earlier sample is in
  band (inclusive) and whose gap is ≤ 2 min; duplicate samples from two apps never count time twice.
- **AC 6** `heartDay` gives min, max and resting = 10th percentile (nearest rank); `restingBpm` is
  `null` under 20 samples; `heart: null` and `zone2Minutes: null` on a day with no samples or without
  the heart-rate grant.
- **AC 7** Workout kinds from Health Connect `ExerciseType`: running 56, 57 → run; biking 8, 9 → ride;
  walking 79 → walk; hiking 37 → hike; swimming 73, 74 → swim; strength 70, 81 → strength; HIIT 36 →
  interval; yoga 83 → yoga; else other. `minutes` rounded; `exerciseCount` = distinct segment types or
  `null`; `avgBpm` / `zone2Minutes` from samples inside the session (`null` without samples or grant);
  `distanceMeters` from `aggregateRecord` Distance over the session, `null` with no data origin or no
  distance grant. A session overlapping a longer kept one by more than half its own length is dropped.
- **AC 8** `vo2Max` is the latest `Vo2Max` reading in the last 30 local days, rounded to 0.1, else `null`.
- **AC 9** Each read runs only when its type is granted; a missing grant gives that part's empty value.
  Nothing granted → `permissionDenied`. Some or all granted and no data at all → `empty`, whose `data`
  is a full week: `today`, `readAt`, 7 dated days with `null` values, `sleep: null`, `workouts: []`,
  `vo2Max: null`.
- **AC 10** Any rejected read makes `getWeek` (or `getHistoryCount`) reject once, with no retry inside
  the source and the fixed message "Something went wrong while reading your data." (no value, no
  native text). `useHealthWeek` uses `retry: false`.
- **AC 11** Date-only vs instant: a workout 23:30–00:30 has `date` = the 23:30 local day; samples at
  23:59 (in band) and 00:00 add one minute to the earlier day; `date`, `today`, `ActivityDay.date`,
  `Vo2MaxReading.date` are `YYYY-MM-DD`; `start`, `end`, `readAt`, sample `time` are ISO instants.
- **AC 12** `getHistoryCount` over 30 local days: Health Connect uses one `aggregateGroupByPeriod` per
  steps / heart rate (days with data origins) and paged `readRecords` for the others; not granted →
  `permissionDenied`; zero → `empty`. Calls are independent: one rejecting does not affect another.
- **AC 13** FakeSource `ready` at its default clock returns: steps F→T `9810, 12034, 4120, 8265, 10102,
  7421, 6482`; heart low `53 54 52 55 54 52 53`, high `148 162 118 141 155 139 134`, resting
  `58 57 56 59 57 56 56`; Zone 2 `33 0 40 0 0 0 22` (week 95); sleep 22:48 → 06:00, 432 min, deep 95 ·
  REM 95 · light 207 · awake 35; `vo2Max: null`; `readAt` = the clock. Workouts, newest first:
  `{ id: 'fake-1', kind: 'ride', title: 'Zone 2 ride', date: '2026-12-03', 07:00–07:45, minutes: 45,
  distanceMeters: null, avgBpm: 132, zone2Minutes: 22, exerciseCount: null }`,
  `{ id: 'fake-2', kind: 'strength', title: 'Strength, lower body', date: '2026-12-01', 18:00–18:50,
  minutes: 50, distanceMeters: null, avgBpm: null, zone2Minutes: 0, exerciseCount: 6 }`,
  `{ id: 'fake-3', kind: 'run', title: 'Easy run', date: '2026-11-29', 08:00–08:31, minutes: 31,
  distanceMeters: 5200, avgBpm: 138, zone2Minutes: 25, exerciseCount: null }`.
  History counts: steps 30, workouts 11, heartRate 30, sleep 27, vo2Max `empty`.
- **AC 14** FakeSource takes its scenario from `getActiveScenario()?.flags.health` on each call, else
  the constructor's, else `ready`. `earlyMorning`: today `steps: 2140`, `zone2Minutes: 0`, no ride,
  `readAt` = today 07:40 local, rest as `ready`. `permissionDenied`: `denied` / `permissionDenied`
  until `requestAccess()`. `notInstalled` / `updateRequired`: access returns them, reads reject with
  `HealthSourceError` of that reason. `empty`: `empty` with the AC 9 week. `error`: reads reject (AC 10).
- **AC 15** `app.json` `android.permissions` holds exactly the six `android.permission.health.READ_*`
  (steps, heart rate, sleep, exercise, distance, VO2 max); nothing else in `app.json` changes. The
  rebuilt dev APK on Pixel_8 declares those six (recorded in the PR).
- **AC 16** No file outside `src/shared/health/` imports `react-native-health-connect`; no `console.*`
  in changed files.

## Trap domains

- **Health data:** values never enter an `Error` message or log; `HealthSourceError` text stays
  fixed. Library records stop at the mapper. No retry inside sources (TanStack Query owns retry, off).
- **Permissions config:** only the three Q1 reads are added. `docs/architecture.md` D8 still lists
  three reads: stale and merge-protected; the PR body says so (no unit owns it, proposal ⚠). The real
  permission sheet is checked on the Pixel_8 dev build (Q2); grant flow on the phone stays the owner's.
- **Date/TZ:** AC 11. Local dates via `local-date.ts`; no `new Date('YYYY-MM-DD')`. Sleep keeps v1's
  "longest session ending today, else yesterday".
- **History limit:** Health Connect gives ~30 days without the history grant; the 7-day window and the
  30-day lookbacks fit. Sparse real data renders as `null`, never fabricated.
- **Storage, logging, sync:** none added here.
