```yaml
unit: u5
intent: health-dashboard
depth: D2
packaging: chain A / sub-PR 5
after: [u4]
verify: bash -c 'a=src/features/health/data/__tests__/fake-source.test.ts; b=src/features/health/data/__tests__/health-connect-source.test.ts; c=src/features/health/data/__tests__/health-connect-mapper.test.ts; for f in "$a" "$b" "$c"; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest "$a" "$b" "$c" && grep -q READ_HEART_RATE app.json && grep -q READ_SLEEP app.json && npx tsc --noEmit'
merge: hold
```

# Heart rate, sleep and steps history data, in both sources

`H/` is `src/features/health/`.

## Problem

After u4, `HealthConnectSource` reads only steps: `heartRate` is `[]` and `sleep` is `null`. The
detail screens (u6) and the History tab (u7) need steps history, one day of heart rate and one
night of sleep, from both `HealthConnectSource` and `FakeSource`.

## Change

### Repository interface

`HealthRepository` (`H/data/health-repository.ts`) gains:

- `getStepsHistory(days: number): Promise<RepositoryResult<StepsDay[]>>`
- `getHeartRate(date: string): Promise<RepositoryResult<HeartRateSample[]>>`
- `getSleep(date: string): Promise<RepositoryResult<SleepSession>>`

The types are the ones u2 defines in `H/types.ts`. Change that file only if a bound shape is missing.

Contract for both sources:

- `days` is an integer of 1 or more; `date` is a local `YYYY-MM-DD`. Anything else rejects.
- `getStepsHistory(n)` returns exactly `n` local days ending today, oldest first, with `count: 0`
  for a day without records. No step data in any of the `n` days gives `empty`.
- `getHeartRate(date)` returns the samples whose local date is `date`, oldest first, none dropped
  or averaged. So the last one is "now" and the lowest one is the resting value. None gives `empty`.
- `getSleep(date)` returns the latest finished night as of `date` (u2's `sleep` rule): among the
  sessions whose end falls on local `date`, the longest (a nap loses); if none ends that day, the
  same choice for the day before. Neither gives `empty`. "Last night" is `getSleep(today)`.

### Mapper (`H/data/health-connect-mapper.ts`)

Pure functions added next to u4's `toStepDays`. Record shapes of `react-native-health-connect` 4.1.3:

| Record | Fields used | Our type |
|---|---|---|
| `HeartRate` | `samples[]: {time, beatsPerMinute}` (a series per record) | `HeartRateSample {time, bpm}` |
| `SleepSession` | `startTime`, `endTime`, `stages?[]: {startTime, endTime, stage: number}` | `SleepSession {start, end, stages}` |

| Library stage | Value | Our `kind` |
|---|---|---|
| UNKNOWN, SLEEPING, any other number | 0, 2, other | `unknown` |
| AWAKE, OUT_OF_BED | 1, 3 | `awake` |
| LIGHT, DEEP, REM | 4, 5, 6 | `light`, `deep`, `rem` |

- Heart rate: flatten all records, keep samples on the requested local date, sort by time.
- Sleep: missing `stages` becomes `[]`; stages are sorted by start.
- The stage lookup is a local table and library imports are type-only, so the mapper test needs no mock.
- Local dates: use u2's `toLocalDate` (`H/data/local-date.ts`). Parse a `date` string from its
  parts, never `new Date('YYYY-MM-DD')` (that is UTC), and step days by calendar, not by 24 hours.

### `HealthConnectSource`

- Every new method runs u4's `ensureReady()`, so "not installed" and "needs update" reject with
  u4's `HealthSourceError`. `openSettings`, `toErrorMessage` and `createHealthRepository`
  (`H/data/create-health-repository.ts`) stay as they are.
- Each method checks its own read permission (`Steps`, `HeartRate`, `SleepSession`) and returns
  `permissionDenied` without reading when it is missing.
- Heart rate and sleep use `readRecords` (D2) with a `between` filter ending at 00:00 local of the
  day after `date`. It starts at 00:00 local one day before `date` for heart rate and two days
  before for sleep, so a record that crosses midnight is not lost. The mapper then picks by date.
- `readRecords` returns at most 1000 records per page. Stop on any falsy `pageToken`: the native
  side returns `pageToken: null` on the last page. Never send a falsy one (omit the key), because
  a sent `null` restarts at page one.
- `getStepsHistory(n)` and `getTodaySummary().stepsWeek` both use u4's `readDailySteps(days)` (one
  `aggregateGroupByPeriod`, period `DAYS`) and strip `hasData` from the result. `empty` means no
  day has `hasData`. No `aggregateRecord` call.
- `requestPermissions()` asks for read access to the three record types and resolves `true` when
  at least one of the three is granted. Nothing else is requested: no resting heart rate, no
  history permission, no write access.
- Errors reject. No message, log or error text carries a record, sample or count.

`getTodaySummary` fills `heartRate` with today's samples and `sleep` with exactly the
`getSleep(today)` selection: same read window, same previous-day fallback, one shared code path.

#### Permission rule, against u4's steps gate

Q3 — partial permissions: show whatever data exists; with no data and a permission missing, show Allow access; replaces u4's steps-only rule (decided)

u4 returns `permissionDenied` whenever Steps read is not granted, asks for Steps only, and returns
`empty` when no day has steps data. With three permissions partial grants are possible, so u5
replaces that gate:

| Situation | Result |
|---|---|
| none of the three granted | `permissionDenied` |
| some granted, and a granted metric has data | `ok`; a metric not granted or without data is `steps: null`, `heartRate: []`, `sleep: null`. `stepsWeek` is always seven days (u2), zero-filled when steps are not granted |
| no data, at least one permission missing | `permissionDenied`, so the user can still grant the rest |
| no data, all three granted | `empty` |
| any read fails | rejects |

A permission not granted means its record type is not read. "Steps has data" means some day has
`hasData`; within an `ok` result `steps` follows u4's rule (today's count, else `null`).

Effect on u4's tests: "nothing granted" (its AC 3) still holds. "No steps data gives `empty`" (AC 5)
now needs all three granted. Its AC 6 and AC 10 lists grow from one permission to three.

### `FakeSource`

The three methods follow the constructor scenario exactly as `getTodaySummary` does, including any
change `requestPermissions` makes: `error` rejects, `empty` and `permissionDenied` return that status.
In `ready` (u2's data), "today" is the local date of `now`, and:

- `getStepsHistory(7)` equals the summary's `stepsWeek`; fewer days is its tail; more days repeats
  the seven fixture counts backwards under earlier dates.
- `getHeartRate(today)` equals the summary's `heartRate`; another date gives `empty`.
- `getSleep(today)` and `getSleep` of the day that session ends both equal the summary's `sleep`
  (before 06:00 that is yesterday); any other date gives `empty`.

### Config

`app.json` `expo.android.permissions` gains `android.permission.health.READ_HEART_RATE` and
`android.permission.health.READ_SLEEP`, next to u4's `READ_STEPS`.

## Approaches

- **Chosen:** read records over a widened window and decide the local day in the mapper. One pure,
  testable rule; costs reading up to one extra day.
- Exact-day filter in the query: less data, but depends on how Health Connect treats records that
  cross midnight, which no test here can show.
- `aggregateRecord` for heart rate and sleep: cheaper, but gives no samples or stages, and D2 says
  `readRecords` for samples.

## Out of scope

Screens, hooks and charts (u6, u7), a stored history, the 30-day history permission (D8), SQLite
and sync (Q1: deferred to a follow-up run), merging overlapping sources or sleep sessions.

## Acceptance criteria

Tests use `FakeSource` or a mocked library. Test timestamps are built from local date parts, so
they hold in any time zone. `M`, `S`, `F` are the mapper, source and fake test files in `H/data/__tests__/`.

- AC 1. `npx tsc --noEmit` passes with both sources implementing the three new methods, and with
  `HeartRate` and `SleepSession` test fixtures typed against the library's record types.
- AC 2. `CI=1 npx jest M`: heart rate samples from several unordered records come out flat, sorted,
  renamed to `bpm`, with samples of the neighbouring days removed, including one record that crosses midnight.
- AC 3. `CI=1 npx jest M`: each stage value 0 to 6 and one unlisted number map as in the table;
  missing stages give `[]`; unordered stages come out sorted.
- AC 4. `CI=1 npx jest M`: a session from the previous evening to this morning belongs to this
  morning's date; the longest session ending that day wins over a nap; with none ending that day
  the previous day's is picked; with neither there is no session.
- AC 5. `CI=1 npx jest S`: heart rate with two mocked pages, the last returning `pageToken: null`,
  returns the samples of both in exactly two calls; the first call has no `pageToken` key and the
  second carries the first page's token; heart rate and sleep time filters have the bounds above.
- AC 6. `CI=1 npx jest S`: each new method returns `permissionDenied` without reading when its
  permission is missing, `empty` for no data, and rejects when the library rejects, when the SDK
  is unavailable and on a malformed `date` or `days`.
- AC 7. `CI=1 npx jest S`: `getStepsHistory(7)` returns seven consecutive local dates ending today,
  zero-filled, without `hasData`, equal to the summary's `stepsWeek`, from one
  `aggregateGroupByPeriod` call.
- AC 8. `CI=1 npx jest S`: `getTodaySummary` fills `heartRate` and `sleep`; with no session ending
  today and one ending yesterday, its `sleep` is that one and equals `getSleep(today)`, with the
  same time filter; a case for each row of the permission table passes.
- AC 9. `CI=1 npx jest S`: `requestPermissions` asks for exactly the three read permissions; it is
  `true` with one granted and `false` with none.
- AC 10. `CI=1 npx jest F`: all four scenarios for the three methods, and the three `ready`
  equalities with the summary, including `getStepsHistory(3)` and `getStepsHistory(10)` lengths.
- AC 11. `TZ=America/Los_Angeles CI=1 npx jest M S F` and `TZ=Pacific/Kiritimati CI=1 npx jest M S F`
  pass, with a mapper case for a date next to a clock change (2026-11-01).
- AC 12. `grep -q READ_HEART_RATE app.json && grep -q READ_SLEEP app.json` succeeds, and
  `grep -qE "READ_RESTING_HEART_RATE|READ_HEALTH_DATA_HISTORY|health\.WRITE" app.json` finds nothing.
- AC 13. `npx expo lint`, `CI=1 npx jest`, `npx expo export --platform android --output-dir .cache/export`
  and `npx expo-doctor` pass.

- AC 14. `bash -c '! grep -rnE "console\.(log|info|warn|error|debug)" src/features/health'` succeeds.

## Not covered by gates

- Record shapes are read from the library's source; no real data is seen. A watch's actual stage
  values, page sizes and midnight behaviour are unproven until the phone check.
- After u4 and u5 the owner runs `npx expo prebuild --platform android --clean` in the main
  checkout, rebuilds, and grants the three permissions on the phone.
- `app.json` is merge-protected: it needs the owner's signature.

## Implementation

1. Read u2's and u4's landed code in `H/data/` and their tests; reuse the fixtures, `ensureReady`,
   `readDailySteps` and `toLocalDate`. Test first (superpowers:test-driven-development).
2. Mapper functions and a new `health-connect-mapper.test.ts`: AC 2 to 4.
3. Interface plus `FakeSource`: AC 10. Add the three methods to the `HealthRepository` stubs in
   `H/components/__tests__/summary-screen.test.tsx` (u3, u4), which otherwise stop type-checking.
4. `HealthConnectSource`: new methods, then summary and permissions. Extend the library mock in its
   test with `readRecords`; update u4's AC 5 and AC 6 cases per the permission rule: AC 5 to 9.
5. `app.json` permissions. Run the `verify:` command, then AC 11 to 14, and delete `.cache/export`.

Expected files: `H/data/{health-repository,fake-source,health-connect-source,health-connect-mapper}.ts`,
`app.json`, the three test files, `H/components/__tests__/summary-screen.test.tsx`, and
`H/types.ts` only if needed.
