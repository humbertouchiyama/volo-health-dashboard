```yaml
unit: u5
intent: volo-v2
depth: D3
packaging: chain A / sub-PR 5
after: [u4]
verify: bash -c 'for f in src/shared/health/__tests__/healthkit-source.test.ts src/shared/health/__tests__/healthkit-mapper.test.ts src/shared/health/create-health-repository.ios.ts src/shared/health/__tests__/create-health-repository-ios.test.ts; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/shared/health && npx tsc --noEmit && grep -q react-native-healthkit app.json || exit 1; node -e "const e=require(\"./app.json\").expo; const p=(e.plugins||[]).find((x)=>Array.isArray(x)&&x[0]===\"@kingstinct/react-native-healthkit\"); const o=p&&p[1]; if(!o||typeof o.NSHealthShareUsageDescription!==\"string\"||o.NSHealthUpdateUsageDescription!==false||o.background!==false||!e.ios||e.ios.bundleIdentifier!==\"dev.practice.healthdashboard\"){console.log(\"VERIFY app.json healthkit\");process.exit(1)}" || exit 1; rm -rf .cache/export-u5; npx expo export --platform android --no-bytecode --output-dir .cache/export-u5 >/dev/null || exit 1; if grep -rqE "react-native-healthkit|HKQuantityTypeIdentifier" .cache/export-u5; then echo "VERIFY healthkit in android bundle"; exit 1; fi; rm -rf .cache/export-u5'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/. No pixels in this unit, only data: `Connect.dc.html` lists the six iOS read types, and `ConnectIOS.dc.html` is the iOS copy that u7 draws.

Answers:
- **Q1** (owner): read workouts, distance and VO2 max as well. Resting heart rate and Zone 2 are *derived* from heart rate, never read from `HKQuantityTypeIdentifierRestingHeartRate`. VO2 max with no data is `null`.
- **Q2**: does not apply. No gate builds iOS (⚠ "no gate sees iOS").

Visual scope: none. This is a data source plus `app.json`. u7, u8 and u11 render its data.

# iOS HealthKit adapter and platform selection

## Problem

u4 defines the platform-neutral `HealthRepository` (spec 04) and an Android adapter. On iOS, `createHealthRepository` still returns `FakeSource`. The owner wants HealthKit on the borrowed iPhone.

## Library check (2026-12-03, npm registry and the package source)

- `@kingstinct/react-native-healthkit@16.2.0` is the latest (2026-10-12). Its peers are react >=19, react-native >=0.79 and react-native-nitro-modules >=0.35 (latest 0.37.2).
  It depends on `@react-native-healthkit/core@16.2.0`. The repo has RN 0.88.1, React 19.3 and Expo 58.1, so every peer range holds.
  It is a Nitro (New Architecture) module and is not in Expo Go, so it needs a dev build.
  Expo autolinking links transitive React Native modules from SDK 54 on (docs.expo.dev/modules/autolinking), so `core` needs no direct entry in package.json.
- Config plugin options: `NSHealthShareUsageDescription` (string), `NSHealthUpdateUsageDescription` (string or `false`), `background` (default on).
- API used:
  - `isHealthDataAvailable()`
  - `requestAuthorization({ toRead })`
  - `getRequestStatusForAuthorization({ toRead })`, returning `AuthorizationRequestStatus` unknown 0, shouldRequest 1, unnecessary 2
  - `queryStatisticsCollectionForQuantity(id, stats, anchorDate, { day: 1 }, { filter: { date }, unit })`
  - `queryQuantitySamples(id, { limit, ascending, unit, filter })`
  - `queryCategorySamples(id, { limit, filter })`
  - `queryWorkoutSamples({ limit, ascending, filter })`
- In `WorkoutProxy.totalDistance`, `quantity` is in meters, with `unit: "meters"` (WorkoutProxy.swift).

## Design

Chosen (superpowers:brainstorming):
1. **One adapter plus a pure mapper**, the same split as u4. `healthkit-source.ts` is the only file that imports library *values*.
   `healthkit-mapper.ts` uses only `import type` from the library. The HealthKit enum numbers are written as numbers, each with a one-line comment, the same as u4's `ExerciseType`.
2. **Platform selection by file extension.** `create-health-repository.ios.ts` has the same signature as the `.ts` file.
   Metro resolves `.ios.ts` only for iOS, so the Android bundle never contains the library. The verify command greps the Android export to prove it.
3. **A root Jest mock**, `__mocks__/@kingstinct/react-native-healthkit.ts`. The jest-expo preset resolves `.ios.ts` first (React Native preset `defaultPlatform: 'ios'`),
   so any test that imports the factory would otherwise load Nitro. Jest applies root mocks of node modules on its own, so `jest.config.js` stays untouched.
   Tests of the Android/web factory load `../create-health-repository.ts` explicitly.
4. **Daily steps come from HealthKit statistics** (`cumulativeSum`, 1-day interval). HealthKit removes iPhone plus Watch duplicates in statistics.
   Sleep has no statistics, so the mapper picks **one source per night**.

Rejected:
- A `Platform.OS` switch in one factory. The library would be bundled on Android, and its stub warns at load.
- A lazy `require`. It is invisible to tsc and lint.
- A `jest.mock` call in every test. Every future layout test would need to know about it.
- HealthKit's own resting HR (`RestingHeartRate`). Q1 says derive.
- Workout `getStatistic` for average heart rate. u4 derives it from samples, and both platforms must agree.

## Change

| File | Change |
|---|---|
| `src/shared/health/healthkit-source.ts` (new) | `HealthKitSource implements HealthRepository` (`getAccess`, `requestAccess`, `getWeek`, `getHistoryCount`, `openSettings`). Constructor takes `{ now?: () => Date }`. |
| `src/shared/health/healthkit-mapper.ts` (new) | Pure: day totals, heart samples, activity days, sleep, workouts, VO2. |
| `src/shared/health/create-health-repository.ios.ts` (new) | Same signature as `.ts`. Returns `HealthKitSource`, or `FakeSource` when the source is `fake` or the OS is not `ios`. |
| `src/shared/health/__tests__/health-connect-source.test.ts` | The factory `describe` loads `../create-health-repository.ts` explicitly. Cases unchanged. |
| `__mocks__/@kingstinct/react-native-healthkit.ts` (new) | Jest stub. |
| `app.json` | `ios.bundleIdentifier` and the plugin (Implementation in the plan). |
| package.json | Only if u1 did not install them: `npx expo install @kingstinct/react-native-healthkit react-native-nitro-modules`. |

No member is added to or renamed in u4's contract. `zone2Band`, `zone2Minutes` and `heartDay` are imported from `zone2.ts`. `READ_FAILED` and `HEALTH_DATA_TYPES` are imported from `types.ts`.

## Acceptance criteria

- **AC 1 Reads requested.** `requestAccess()` calls `requestAuthorization` once, with `toRead` exactly StepCount, HeartRate, SleepAnalysis, DistanceWalkingRunning, VO2Max and `HKWorkoutTypeIdentifier`, and with no `toShare`. It then returns `getAccess()`.
- **AC 2 Access.** Both `getAccess()` and `requestAccess()` follow these rules, each tested:
  - `isHealthDataAvailable() === false` gives `{ status: 'unsupported' }`, with no other library call.
  - `getRequestStatusForAuthorization` returning `shouldRequest` (1) or `unknown` (0) gives `{ status: 'denied' }`.
  - `unnecessary` (2) gives `{ status: 'granted', types: HEALTH_DATA_TYPES }`, all six in contract order. HealthKit hides denials.
- **AC 3 Week shape.** `getWeek` returns the following, using `zone2Band(age)`:
  - On `unsupported`, it rejects with `HealthSourceError('unsupported')`. On `denied`, it returns `{ status: 'permissionDenied' }`.
  - Otherwise: `today = toLocalDate(now)`, `readAt = now.toISOString()`, and `days` exactly 7, oldest first, last = today.
  - When there is no data at all (u4 AC 9 rule), it returns `empty` with the full null week.
- **AC 4 Steps.** One `queryStatisticsCollectionForQuantity(StepCount, ['cumulativeSum'], anchor, { day: 1 }, { filter: { date: { startDate: anchor, endDate: local midnight after today } }, unit: 'count' })`.
  A day with no bucket or no `sumQuantity` has `steps: null`. Otherwise steps are rounded.
- **AC 5 DST and skipped midnight.** The anchor is `new Date(y, m, d − 6)`. When its hours are not 0 (a skipped midnight), it is `new Date(y, m, d − 7)`. This is the v1 guard.
  Buckets map by `toLocalDate(bucket.startDate)` into the 7 dates.
  - Tests in TZ `America/Santiago` (now 12 Sep 2026 12:00): the anchor's hours are 0, and the dates are 7 consecutive days.
  - Tests in TZ `Asia/Tokyo`: a bucket at local midnight 3 Dec maps to `2026-12-03`. Code that slices `toISOString()` would give 2 Dec and fail.
- **AC 6 Heart.**
  - Heart-rate samples are read from local midnight one day before day 1 to midnight after today, with `unit: 'count/min'`, `limit: 0`, ascending.
  - Per day: `heart = heartDay(daySamples)` and `zone2Minutes = zone2Minutes([...daySamples, firstOfNextDay], band)`. Both are `null` with no samples.
  - An in-band pair at 23:59 and 00:00 adds 1 to the earlier day.
- **AC 7 Workouts.** `queryWorkoutSamples({ limit: 0, ascending: false, filter: { date } })` over the 7 days. Every `Workout` field:
  - `id` is `uuid`. `kind` comes from the table below.
  - `title` is `metadata.HKWorkoutBrandName` when it is a string, else `null`.
  - `date` is `toLocalDate(startDate)`. `start` and `end` are ISO. `minutes` is the rounded `(end − start)`.
  - `distanceMeters` is `Math.round(totalDistance.quantity)` (meters), else `null`.
  - `avgBpm` and `zone2Minutes` come from samples inside the session (both `null` without samples). `exerciseCount` is `null` (HealthKit has no segments).
  - u4's dedupe applies: sort by duration, longest first; drop a workout that overlaps a kept one by more than half its own length.
  - The output is newest first.
  - Kind table (raw `HKWorkoutActivityType`): 37 run, 13 ride, 52 walk, 24 hike, 46 swim, 50 and 20 strength, 63 interval, 57 yoga, anything else other.
- **AC 8 VO2 max.** `queryQuantitySamples(VO2Max, { limit: 1, ascending: false, unit: 'ml/(kg*min)', filter: { date: { startDate: new Date(y, m, d − 30), endDate: now } } })`.
  It gives `{ value: rounded to 0.1, date: toLocalDate(startDate) }`, or `vo2Max: null` when there is none.
- **AC 9 Sleep.** Category samples from local midnight two days before today to midnight after today. They are grouped into nights where the gap is 60 min or less, and `inBed` (0) is ignored.
  - **Per night**, keep only the samples of the `sourceRevision.source.bundleIdentifier` with the most asleep minutes (values 1, 3, 4, 5). A tie goes to the smaller id.
  - Stages: 3 light, 4 deep, 5 REM, 2 awake, 1 unknown. `minutes` is the rounded `(end − start)`.
  - The night chosen is the longest ending today, else yesterday (v1/u4 rule).
  - Fixture: night 1 has Watch stages plus an iPhone `asleepUnspecified` that overlaps them, and keeps the Watch only. Night 2 has the iPhone only, and keeps the iPhone.
- **AC 10 Date-only vs instant.** `today`, `ActivityDay.date`, `Workout.date` and `Vo2MaxReading.date` are `YYYY-MM-DD` from local parts.
  `start`, `end`, `readAt` and sample `time` are `toISOString()`. A workout from 23:30 to 00:30 has `date` = the 23:30 day. No code calls `new Date('YYYY-MM-DD')`.
- **AC 11 History.** `getHistoryCount(type)` covers the last 30 local days. `unsupported` rejects with `HealthSourceError`, `denied` gives `permissionDenied`, and 0 gives `empty`. The counts:
  - steps: days with `sumQuantity`
  - heartRate: days with `discreteAverage`, through the statistics collection
  - workouts: deduped sessions
  - sleep: distinct local wake dates
  - vo2Max: 1 if any reading
- **AC 12 Failures.** Any library rejection in a read or in access makes the call reject once with `new Error(READ_FAILED)`.
  It is a plain `Error`, not a `HealthSourceError`, with no native text and no health values. There is no retry and no `console.*`.
- **AC 13 openSettings.** It calls `Linking.openSettings()` (react-native) once. That opens Volo's page in iOS Settings, which is the way to Health › Data Access.
  A rejection is caught and ignored, and it never throws.
- **AC 14 Factory.**
  - `.ios.ts`: `createHealthRepository('ios', undefined)` returns `HealthKitSource`; `('ios', 'fake')` returns `FakeSource`.
  - `.ts`: u4's cases still pass when loaded explicitly.
  - The Android export contains no `react-native-healthkit` or `HKQuantityTypeIdentifier`. The iOS export contains `HKQuantityTypeIdentifierStepCount` (PR evidence).
- **AC 15 app.json.** It has `ios.bundleIdentifier` `dev.practice.healthdashboard` and the plugin with a string share description, `NSHealthUpdateUsageDescription: false` and `background: false`. `npx expo-doctor` passes (a network failure is an environment fault).
- **AC 16** `npx expo lint`, `npx tsc --noEmit` and the verify command pass. `react-native-healthkit` appears in `src/` outside `__tests__` only in `healthkit-source.ts` and `healthkit-mapper.ts` (type imports).

## Trap domains

- **Health data:** the library is read-only (no `toShare`, no update description, no background delivery). Library records stop at the mapper.
- **Logging:** errors use the fixed `READ_FAILED` text. There is no `console`, and no value goes into an `Error`.
- **Date/TZ:** AC 5 and AC 10. All windows are built from `new Date(y, m, d + k)` local parts.
- **Permissions config:** the iOS plugin and bundle id only. The Android permissions are u4's and stay unchanged.
- **Storage, sync/retry:** not touched. TanStack Query owns retry (off in `useHealthWeek`).

Declared skip (owner, borrowed iPhone): a dev build with the owner's signing team and the HealthKit capability on the App ID.
On the device: the sheet lists six reads, Today shows real data, a denied type renders as no value, and Settings opens.
