# u4 Health source contract + Android adapter — Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** Replace v1's per-metric health repository with a platform-neutral contract (access union,
one `HealthWeek` read, a 30-day per-type count, one shared hook), implemented by
`HealthConnectSource` (six read types, Q1) and a design-faithful, scenario-driven `FakeSource`.

**Architecture:** `src/shared/health/` stays the only place that imports `react-native-health-connect`.
Library records → `health-connect-mapper.ts` → our types. Heart-rate derivations live in library-free
`zone2.ts` so u5 reuses them. See spec `## Design`.

**Tech Stack:** TypeScript strict, `react-native-health-connect` 4.1.3, TanStack Query 5, jest-expo,
Expo SDK 58.

**Spec:** `docs/adw/specs/2026-12-03-volo-v2/04-health-source-android.md`

Rules for every task: comments are one terse line (+ spec ref where useful); no `any`; no `console.*`;
local dates only through `local-date.ts`. Single tests: `CI=1 npx jest <path>`. Commit after each task.

---

### Task 1: Contract types and interface

**Files:** modify `src/shared/health/types.ts`, `src/shared/health/health-repository.ts`

- [ ] Replace `types.ts` with the spec's contract block (`HealthDataType` … `HistoryType`), keeping
  `HeartRateSample`, `SleepStage`, `RepositoryResult` as v1. Delete `StepsDay`, `TodaySummary`.
- [ ] Add `export const HEALTH_DATA_TYPES: HealthDataType[] = ['steps', 'heartRate', 'sleep', 'workouts', 'distance', 'vo2Max'];`
  and `export const READ_FAILED = 'Something went wrong while reading your data.';` (AC 10).
- [ ] `health-repository.ts`: the spec's `HealthRepository`; `HealthSourceErrorReason` gains
  `'unsupported'` with message `'This device has no health data store.'`; others unchanged.
- [ ] `npx tsc --noEmit` fails in sources and tests until Tasks 4–6: expected.

### Task 2: `zone2.ts` (TDD)

**Files:** create `src/shared/health/zone2.ts`, `src/shared/health/__tests__/zone2.test.ts`

- [ ] Failing tests:
  - `zone2Band(37)` → `{ minBpm: 110, maxBpm: 128 }`; `zone2Band(null)` equals `zone2Band(40)` = `{ 108, 126 }` (AC 4).
  - `zone2Minutes`: 11 samples one minute apart at 120 → 10; a 5-min gap after an in-band sample adds
    0; out-of-band earlier sample adds 0; 110 and 128 count; the 11 samples duplicated → 10; unsorted
    input is sorted first; `[]` → 0 (AC 5).
  - `heartDay`: `[]` → `null`; 19 samples → `restingBpm: null`; 100 samples 50..149 →
    `{ lowBpm: 50, highBpm: 149, restingBpm: 59 }` (nearest rank `ceil(0.1 n)`-th smallest) (AC 6).
- [ ] Run → FAIL. Implement:

```ts
const MAX_GAP_MS = 2 * 60_000; // AC 5
const RESTING_MIN_SAMPLES = 20; // AC 6
export function zone2Band(age: number | null): Zone2Band; // 220 − (age ?? 40); round 60 % and 70 %
export function zone2Minutes(samples: HeartRateSample[], band: Zone2Band): number;
export function heartDay(samples: HeartRateSample[]): HeartDay | null;
```

  `zone2Minutes`: sort by `Date.parse(time)`, add `next − prev` when `prev.bpm` is in band and
  `0 < gap ≤ MAX_GAP_MS`; return `Math.round(ms / 60_000)`. Zero gaps make duplicates harmless.
- [ ] Run → PASS. Commit `u4: zone2 band, minutes, heart day`.

### Task 3: Mapper additions (TDD)

**Files:** modify `src/shared/health/health-connect-mapper.ts`, `src/shared/health/__tests__/health-connect-mapper.test.ts`

- [ ] Keep `toStepDays` and tests. `toSleepSession` adds `minutes` (rounded); update expectations.
- [ ] `toHeartRateSamples(records)`: all samples, sorted, no date filter. Update tests.
- [ ] Failing tests, then implement:
  - `toWorkoutKind(exerciseType: number): WorkoutKind` — AC 7 table, comment `// Library ExerciseType values.`
    (raw numbers like v1's sleep stages; the module is mocked in tests). Test every listed number and 999.
  - `toWorkouts(records, samples, band | null): Omit<Workout, 'distanceMeters'>[]`, `records` as
    `Pick<ExerciseSessionRecord, 'startTime' | 'endTime' | 'exerciseType' | 'title' | 'segments' | 'metadata'>[]`;
    `band` null = no heart grant → `avgBpm`/`zone2Minutes` null. `id = metadata?.id ?? startTime`;
    `date = toLocalDate(new Date(startTime))`; `exerciseCount = new Set(segments.map(s => s.segmentType)).size || null`;
    inside-session samples → rounded mean / `zone2Minutes`, both `null` when none; dedupe (sort by
    duration desc, drop one overlapping a kept session by > half its own length); newest first.
    Tests: no segments → `exerciseCount: null`; watch + phone copies → one; 23:30–00:30 → `date` of
    the 23:30 day (AC 11); no samples → `avgBpm: null, zone2Minutes: null`.
  - `toVo2Max(records)` — latest by `time`, 0.1 rounding, local date; `[]` → `null` (AC 8).
  - `toDistanceMeters({ DISTANCE, dataOrigins })` — `null` when `dataOrigins` empty, else `Math.round(DISTANCE.inMeters)`.
- [ ] Run → PASS. Commit.

### Task 4: `HealthConnectSource` rewrite (TDD)

**Files:** modify `src/shared/health/health-connect-source.ts`, `src/shared/health/__tests__/health-connect-source.test.ts`

- [ ] Setup: keep v1's `jest.mock('react-native-health-connect', …)` and add `aggregateRecord: jest.fn()`;
  keep the `readRecords` cast (native `pageToken: null`). Clock `now: () => new Date(2026, 11, 3, 18, 30)`.
  Helper `givenRecords({ HeartRate, SleepSession, ExerciseSession, Vo2Max })` routes `readRecords` by type.
- [ ] Failing tests (one `it` each):
  - AC 1: for both `getAccess` and `requestAccess`: SDK unavailable → `notInstalled`, update required
    → `updateRequired`, neither `initialize` nor `requestPermission` called, no throw. None granted →
    `denied`; steps + sleep → `{ status: 'granted', types: ['steps', 'sleep'] }`.
  - AC 2: `requestPermission` gets exactly the six `{ accessType: 'read', recordType }`.
  - AC 3: 7 days, last `2026-12-03`; empty `dataOrigins` → `steps: null`; v1 DST test kept; HeartRate
    `readRecords` `timeRangeFilter.startTime` equals `new Date(2026, 10, 26).toISOString()` (one day
    before day 1, 27 Nov) and `endTime` local midnight 4 Dec.
  - AC 6 / AC 11: samples on two days fill each day's `heart` and `zone2Minutes` (`age: 37`); a day
    without samples → `heart: null, zone2Minutes: null`; in-band 23:59 + 00:00 pair adds 1 to the
    earlier day; `zone2Band` echoed; `readAt` = clock ISO.
  - AC 7: one session + Distance `{ DISTANCE: { inMeters: 5200.4 }, dataOrigins: ['x'] }` → 5200,
    `aggregateRecord` called with `recordType: 'Distance'` and the session window; no distance grant →
    `null`, `aggregateRecord` not called.
  - AC 8: two Vo2Max records → latest; read starts 30 local days before today.
  - AC 9: only steps granted → no `readRecords`, `heart: null`, `zone2Minutes: null`, `workouts: []`;
    nothing granted → `permissionDenied`; granted (all, or only steps) and no data → `empty` with 7 dated
    null days, `sleep: null`, `workouts: []`, `vo2Max: null`.
  - AC 10: `readRecords` rejecting with `new Error('bpm 152 at …')` → `getWeek` rejects with message
    `READ_FAILED`, and `readRecords` was called once per type (no retry).
  - AC 12: `getHistoryCount` — steps: one `aggregateGroupByPeriod` over 30 days, 2 days with origins →
    `{ ok, 2 }`; heartRate same via `HeartRate` groups; workouts: 3 sessions with a duplicate → 2;
    sleep: two sessions waking the same local date → 1; vo2Max: any reading → 1, none → `empty`;
    type not granted → `permissionDenied`; one type rejecting leaves a parallel call for another
    resolving (`Promise.allSettled` in the test).
  - Paging: HeartRate `pageToken` followed until `null` (v1 test kept).
  - `createHealthRepository` tests from v1 kept.
- [ ] Run → FAIL. Implement:
  - `RECORD_TYPES: Record<HealthDataType, …>`: steps→`Steps`, heartRate→`HeartRate`, sleep→`SleepSession`,
    workouts→`ExerciseSession`, distance→`Distance`, vo2Max→`Vo2Max`; `READS` from `HEALTH_DATA_TYPES`.
  - `availability(): Promise<'notInstalled' | 'updateRequired' | null>` from `getSdkStatus`.
    `getAccess` / `requestAccess` return early on non-null, then `ensureReady()` (v1) and
    `getGrantedPermissions()` / `requestPermission(READS)` → `toAccess(granted)`. `ensureReady` throws
    `HealthSourceError(reason)` from the same helper for reads.
  - `getWeek({ age })`: `ensureReady`; granted types; none → `permissionDenied`. `band = zone2Band(age)`.
    Wrap the reads in `try { … } catch { throw new Error(READ_FAILED); }` (after `ensureReady`, so
    `HealthSourceError` passes through). `Promise.all`, each only when granted: steps via v1
    `readDailySteps(7, now)`; HeartRate via generalised `readAllRecords(type, startTime, endTime)` from
    local midnight one day before day 1 to midnight after today; sleep v1 window; ExerciseSession over
    the 7 days; Vo2Max over 30 days. Distances: `Promise.all` of `aggregateRecord` per workout.
  - Per day: `daySamples` by `toLocalDate(new Date(time))`; `heartDay(daySamples)`;
    `zone2Minutes([...daySamples, firstOfNextDay], band)`; both `null` when `daySamples` is empty.
  - Empty rule: no day with steps or heart, no sleep, no workout, no vo2Max → `{ status: 'empty', data }`.
  - `getHistoryCount(type)`: `ensureReady`; not granted → `permissionDenied`; one read per AC 12, same
    `READ_FAILED` wrap; `0` → `empty`.
  - `openSettings()` → `openHealthConnectSettings()`.
- [ ] Run → PASS. Commit `u4: HealthConnectSource on the week contract`.

### Task 5: Scenario flag and `FakeSource` (TDD)

**Files:** modify `src/shared/visual/scenario.ts` (+ its test), `src/shared/health/fake-source.ts`,
`src/shared/health/__tests__/fake-source.test.ts`

- [ ] `scenario.ts`: export `type FakeHealthScenario = 'ready' | 'earlyMorning' | 'empty' | 'permissionDenied' | 'notInstalled' | 'updateRequired' | 'error';`
  and widen `ScenarioFlags` with `health?: FakeHealthScenario`. Add one test that a scenario with
  `flags: { network: 'online', health: 'earlyMorning' }` round-trips through `setActiveScenario` /
  `getActiveScenario`. Existing u1 tests stay green. `fake-source.ts` imports the type from there.
- [ ] Failing fake tests (reset with `setActiveScenario(null)` in `afterEach`):
  - AC 13: default clock `getWeek({ age: 37 })` → `today: '2026-12-03'`, `weekday` of `days` Fri…Thu,
    every AC 13 number and each workout object deep-equal (instants built with local `new Date(y, m, d, h, min)`);
    sleep stage minutes per kind; `readAt` = `DESIGN_NOW.toISOString()`; history counts.
  - AC 14: constructor `ready` + `setActiveScenario({ route: null, flags: { network: 'online', health: 'earlyMorning' } })`
    set AFTER construction → today `steps: 2140`, `zone2Minutes: 0`, no `fake-1`, `readAt` 07:40 local;
    clearing the scenario returns `ready` on the next call.
  - `permissionDenied`: `getAccess` → `denied`, `getWeek` / `getHistoryCount` → `permissionDenied`;
    after `requestAccess` → `granted` (six types) and `ok`.
  - `notInstalled` / `updateRequired`: access returns them; `getWeek` rejects `HealthSourceError` with
    that reason. `empty` → AC 9 week. `error` → rejects with `READ_FAILED`. `openSettings` no throw.
  - `now` option (Mon 7 Dec 2026) → first day Tue 1 Dec, numbers unchanged.
- [ ] Run → FAIL. Implement:

```ts
export const DESIGN_NOW = new Date(2026, 11, 3, 18, 30); // Thu: days read F S S M T W T
export class FakeSource implements HealthRepository {
  constructor(options: { scenario?: FakeHealthScenario; now?: Date } = {});
  private scenario(): FakeHealthScenario; // getActiveScenario()?.flags.health ?? this.initial ?? 'ready'
}
const SLEEP_SEQUENCE: [SleepStage['kind'], number][] = [['awake', 8], ['light', 30], ['deep', 45] /* … Move.dc.html seq, W/L/D/R → awake/light/deep/rem */];
```

  - Days 0..6 = 6 days ago..today from the AC 13 arrays; `zone2Band(age)` echoed only.
  - Workouts at local times on the fake week per AC 13 (days 6, 4, 2). Sleep ends 06:00 on `today`
    (yesterday if `now` is before 06:00), starts 432 min earlier.
  - Order of checks per call: `notInstalled` / `updateRequired` → `granted` flag (false only for
    `permissionDenied` until `requestAccess`) → `empty` → `error` → data.
- [ ] Run → PASS. Commit `u4: FakeSource with design numbers and scenario flag`.

### Task 6: `useHealthWeek` (TDD)

**Files:** create `src/shared/health/use-health-week.ts`, `src/shared/health/__tests__/use-health-week.test.tsx`

- [ ] Failing tests with `renderHook` from `@testing-library/react-native`, a fresh `QueryClient` and
  `HealthRepositoryProvider` with a `FakeSource`: resolves `ok` with `zone2Band` for 37; key is
  `['health', 'week', 37]`; `enabled: false` makes no call; a rejecting repository gives `isError`
  after exactly one call.
- [ ] Implement: `useQuery({ queryKey: [...HEALTH_WEEK_KEY, age], queryFn: () => repo.getWeek({ age }), retry: false, enabled })`
  with the repository from `useHealthRepository()`. Callers pass `labs profile.chronologicalAge ?? null`
  and `enabled` = labs query settled (spec Design).
- [ ] Run → PASS. Commit.

### Task 7: Permissions in `app.json`

- [ ] In `expo.android.permissions` append after `READ_SLEEP`: `"android.permission.health.READ_EXERCISE"`,
  `"android.permission.health.READ_DISTANCE"`, `"android.permission.health.READ_VO2_MAX"`. Nothing else
  (AC 15; Expo v58 config: `android.permissions` adds to the manifest).
- [ ] `npx expo-doctor` (gate 5; network failure = environment fault). Commit
  `u4: Health Connect reads for workouts, distance, VO2 max (Q1)`.

### Task 8: Dev APK rebuild and permission check on Pixel_8 (Q2)

- [ ] From the u4 worktree root, follow `shared.md` §4's volo-v2 exception exactly (u1 D-4): `S` from
  `bash scripts/visual/render.sh --boot`; prebuild + `assembleDebug` + `adb -s "$S" install -r`, run in
  the background with one blocking wait; then rewrite the stamp `devbuild.txt` as §4 says.
- [ ] `adb -s "$S" shell dumpsys package dev.practice.healthdashboard | grep -o "android.permission.health.READ_[A-Z0-9_]*" | LC_ALL=C sort -u`
  → exactly the six (AC 15).
- [ ] Permission screen: `adb -s "$S" shell am start -a android.health.connect.action.MANAGE_HEALTH_PERMISSIONS --es android.intent.extra.PACKAGE_NAME dev.practice.healthdashboard`,
  then `adb -s "$S" exec-out screencap -p > .cache/visual/u4-permissions.png`; confirm by reading the
  image that six read types are listed. If the intent is refused, record a declared skip (build.md §6).
- [ ] Record both results (list + screenshot path or skip) for the PR body. Nothing is committed here.

### Task 9: Sweep and gates

- [ ] `grep -rn "react-native-health-connect" src --include='*.ts' --include='*.tsx'` → only
  `src/shared/health/` (AC 16); `grep -rn "console\." src/shared/health` → empty;
  `grep -rn "getTodaySummary\|getStepsHistory\|TodaySummary\|StepsDay" src` → empty.
- [ ] Gates (build.md §5): `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest` (report the file
  count); `npx expo export --platform android --output-dir "$WT/.cache/export"`, then delete it.
- [ ] Run the spec `verify:` line verbatim.
- [ ] PR body: Task 8 results; `docs/architecture.md` D8 lists three reads, now six (stale,
  merge-protected); `app.json` touched → merge-protected, comes back blocked for signature; the
  contract members u5/u7/u8/u11 consume (spec Contract block).
