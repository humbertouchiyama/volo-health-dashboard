# u5: iOS HealthKit adapter implementation plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** On iOS, `createHealthRepository` returns `HealthKitSource`. It implements u4's `HealthRepository` from HealthKit through
`@kingstinct/react-native-healthkit`. The Android bundle never contains the library.

**Architecture:** A second platform source behind u4's contract. `healthkit-source.ts` is the only file that imports library values.
`healthkit-mapper.ts` is pure and uses type-only imports. Selection is done by `create-health-repository.ios.ts`. A root Jest mock keeps Nitro out of tests.
Derivations come from u4's `zone2.ts`.

**Tech Stack:** Expo 58.1, RN 0.88.1, `@kingstinct/react-native-healthkit` 16.2.x, `react-native-nitro-modules` ≥0.35, jest-expo with Testing Library, TypeScript 6.

**Spec:** docs/adw/specs/2026-12-03-volo-v2/05-healthkit-ios.md

`H` = `src/shared/health`. Code comments are one terse line with a spec ref.

---

### Task 0: Baseline

- [ ] Step 1: Read `H/types.ts`, `H/health-repository.ts`, `H/zone2.ts`, `H/health-connect-mapper.ts`, `H/health-connect-source.ts` and `H/create-health-repository.ts` as u4 merged them.
  Confirm these exports exist: `HEALTH_DATA_TYPES`, `READ_FAILED`, `HealthSourceError('unsupported')`, `zone2Band`, `zone2Minutes`, `heartDay`, `toLocalDate`.
  If any is missing, return `blocked: u4 contract missing <name>`.
- [ ] Step 2: If u4 exported its workout dedupe or its "longest night ending on date" rule, import them in Task 3 rather than copying.
  If not, copy them with the line `// Same rule as health-connect-mapper (spec AC 7/9).`
- [ ] Step 3: `grep -E '"(@kingstinct/react-native-healthkit|react-native-nitro-modules)"' package.json`. If either is missing,
  run `npx expo install @kingstinct/react-native-healthkit react-native-nitro-modules`. Do not add `@react-native-healthkit/core`.
- [ ] Step 4: `CI=1 npx jest src/shared/health`. This is the green baseline.

### Task 1: Root Jest mock

**Files:** create `__mocks__/@kingstinct/react-native-healthkit.ts`.

```ts
// Jest stub: jest-expo resolves .ios.ts first; Nitro has no native side in tests (spec Design 3).
export const AuthorizationRequestStatus = { unknown: 0, shouldRequest: 1, unnecessary: 2 } as const;
export const isHealthDataAvailable = jest.fn(() => false);
export const requestAuthorization = jest.fn(async () => true);
export const getRequestStatusForAuthorization = jest.fn(async () => 1);
export const queryStatisticsCollectionForQuantity = jest.fn(async () => []);
export const queryQuantitySamples = jest.fn(async () => []);
export const queryCategorySamples = jest.fn(async () => []);
export const queryWorkoutSamples = jest.fn(async () => []);
```

- [ ] Step 1: Write the file. Run `CI=1 npx jest src/shared/health`. It is still green: no code imports the library yet.

### Task 2: Factory files (TDD)

**Files:** create `H/create-health-repository.ios.ts` and `H/__tests__/create-health-repository-ios.test.ts`. Modify `H/__tests__/health-connect-source.test.ts` (factory `describe` only).

- [ ] Step 1: In `health-connect-source.test.ts`, replace the factory import with this and keep every u4 case:

```ts
// Explicit .ts: jest-expo would resolve the .ios file (spec Design 3).
const { createHealthRepository } = require('../create-health-repository.ts') as typeof import('../create-health-repository');
```

- [ ] Step 2: New test `create-health-repository-ios.test.ts`, importing `../create-health-repository` (this resolves the `.ios.ts` file):
  `('ios', undefined)` gives `HealthKitSource`; `('ios', 'fake')` gives `FakeSource`; `('android', undefined)` gives `FakeSource` (defensive). It fails, because the module is missing.
- [ ] Step 3: Implement it with the same parameter list and defaults as u4's `.ts` (`os = Platform.OS`, `source = process.env.EXPO_PUBLIC_HEALTH_SOURCE`):

```ts
// iOS only: Metro never resolves this file for Android (spec AC 14).
export function createHealthRepository(os: string = Platform.OS, source: string | undefined = process.env.EXPO_PUBLIC_HEALTH_SOURCE): HealthRepository {
  return os === 'ios' && source !== 'fake' ? new HealthKitSource() : new FakeSource();
}
```

  For now, Task 4 does not exist yet, so create `H/healthkit-source.ts` as a class with the five members, each throwing `new Error(READ_FAILED)`. It is replaced in Task 4.
- [ ] Step 4: `CI=1 npx jest src/shared/health` and `npx tsc --noEmit` pass. Commit `u5: platform factory for iOS`.

### Task 3: Mapper (TDD)

**Files:** create `H/healthkit-mapper.ts` and `H/__tests__/healthkit-mapper.test.ts`. Use `import type` from the library only.

| Function | Input (`Pick<>` of library types) | Output |
|---|---|---|
| `toDayTotals(buckets, dates, pick)` | `startDate`, `sumQuantity?`, `averageQuantity?`; `pick` is `'sum' \| 'average'` | `Map<date, number \| null>` over `dates` |
| `toHeartSamples(samples)` | `startDate`, `quantity` | `HeartRateSample[]` sorted, `time` ISO |
| `toActivityDays(dates, steps, samples, band)` | outputs of the two above | `ActivityDay[]` (AC 6) |
| `toWorkouts(workouts, samples, band)` | `uuid`, `workoutActivityType`, `startDate`, `endDate`, `totalDistance?`, `metadata` | `Workout[]` deduped, newest first (AC 7) |
| `toSleepNights(samples)` | `startDate`, `endDate`, `value`, `sourceRevision.source.bundleIdentifier` | `SleepSession[]` (AC 9) |
| `pickNight(nights, today)` | | `SleepSession \| null`: longest ending today, else yesterday |
| `toVo2Max(samples)` | `startDate`, `quantity` | `Vo2MaxReading \| null` (AC 8) |

Raw numbers with one comment each: `// HKWorkoutActivityType raw values.` and `// HKCategoryValueSleepAnalysis raw values.`

- [ ] Step 1: Write the failing tests, one `it` each. TZ blocks set `process.env.TZ` in `beforeAll` and restore it in `afterAll`:
  1. `toDayTotals`: three dates with one bucket in the middle give `[null, v, null]`. A bucket with no `sumQuantity` gives `null`. `8123.4` gives `8123` (AC 4).
  2. TZ `Asia/Tokyo`: a bucket with `startDate: new Date(2026, 11, 3)` maps to `'2026-12-03'`. This fails if the code slices `toISOString()` (AC 5).
  3. `toActivityDays`: a day without samples has `heart: null, zone2Minutes: null`. In-band samples at 23:59 and 00:00 add 1 to the earlier day. `band = zone2Band(37)` (AC 6).
  4. `toWorkouts`, kind table: each of 37, 13, 52, 24, 46, 50, 20, 63 and 57, plus 999, maps as in AC 7.
  5. `toWorkouts`, fields: `totalDistance: { quantity: 5200.4, unit: 'meters' }` gives `distanceMeters: 5200`. A missing one gives `null`.
     `metadata: { HKWorkoutBrandName: 'Easy run' }` gives `title: 'Easy run'`, and `{}` gives `null`. `exerciseCount` is `null`.
     `minutes` is 31 for 08:00–08:31. `avgBpm` and `zone2Minutes` come from samples inside the session, or `null` without samples.
  6. `toWorkouts`: a 23:30–00:30 workout has `date` = the 23:30 day (AC 10). A Watch copy (07:00–07:45) and a phone copy (07:05–07:40) give one, the longer.
     Output is newest first.
  7. `toSleepNights`, per-night source: night 1 has Watch stages 3, 4, 5, 2 plus an iPhone value 1 that overlaps them, and gives Watch stages only.
     Night 2 has the iPhone only, and gives the iPhone. `inBed` (0) is ignored. `minutes` is rounded end − start (AC 9).
  8. `toSleepNights`: two blocks 90 min apart make two nights. `pickNight` gives the longest ending today, else yesterday, else `null`.
  9. `toVo2Max`: `[]` gives `null`. 41.26 and 43.04 at two times give the newer one, rounded to 0.1, with its local date. In TZ `Asia/Tokyo`, `2026-12-02T16:00Z` gives `'2026-12-03'` (AC 8, AC 10).
- [ ] Step 2: `CI=1 npx jest H/__tests__/healthkit-mapper.test.ts`. Expect FAIL.
- [ ] Step 3: Implement.
  - Dates come from `toLocalDate`. A sample belongs to a day by `toLocalDate(startDate)`.
  - Nights are clustered from all sources (gap of 60 min or less), then the source is picked per night, then stages are built from that source only.
  - Workout heart: samples with `start ≤ time < end` give a rounded mean and `zone2Minutes(inside, band)`.
- [ ] Step 4: Run it again. Expect PASS. Commit `u5: healthkit mapper`.

### Task 4: `HealthKitSource` (TDD)

**Files:** replace `H/healthkit-source.ts` and create `H/__tests__/healthkit-source.test.ts`.

```ts
const READS = [
  'HKQuantityTypeIdentifierStepCount', 'HKQuantityTypeIdentifierHeartRate', 'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierDistanceWalkingRunning', 'HKQuantityTypeIdentifierVO2Max', 'HKWorkoutTypeIdentifier',
] as const; // Read-only set (spec AC 1, Q1).
```

Private helpers:
- `call<T>(fn)`: `try { return await fn() } catch { throw new Error(READ_FAILED) }` (AC 12).
- `access()`: the AC 2 union, with library calls through `call`.
- `window(daysBack)`: `{ startDate: new Date(y, m, d − daysBack), endDate: new Date(y, m, d + 1) }`.
- `anchor()`: the v1 guard (AC 5).

Members:
- `getAccess()` returns `access()`.
- `requestAccess()`: if `unsupported`, return it. Otherwise `call(() => requestAuthorization({ toRead: READS }))`, then `access()`.
- `getWeek({ age })`:
  - Run `access()`. `unsupported` throws `new HealthSourceError('unsupported')`, and `denied` returns `permissionDenied`.
  - Then `Promise.all` inside `call`:
    - Steps statistics (AC 4).
    - Heart rate over `window(7)` (AC 6).
    - Sleep over `window(2)`.
    - Workouts over `window(6)`.
    - VO2 over 30 days, ending at `now`.
  - Assemble with the mapper. Apply the empty rule (u4 AC 9).
- `getHistoryCount(type)`:
  - Run `access()` as above. Over `window(29)` (30 local days):
    - steps and heartRate use statistics `'cumulativeSum'` / `'discreteAverage'` with units `count` / `count/min`.
    - workouts use `toWorkouts(…).length`. sleep counts distinct local `end` dates of `toSleepNights`. vo2Max is 1 or 0.
  - 0 gives `empty`.
- `openSettings()`: `void Linking.openSettings().catch(() => {})` (AC 13).

- [ ] Step 1: Write the failing tests. Use `jest.mocked` on the root mock, `mockReset` in `beforeEach`, clock `() => new Date(2026, 11, 3, 18, 30)`, and `age: 37`:
  1. AC 1: `requestAuthorization` gets `{ toRead: READS }` (sorted compare), and the argument has no `toShare` key.
  2. AC 2, for both access members:
     - Unavailable gives `unsupported`, and no other mock is called.
     - Status 1 gives `denied`, and status 0 gives `denied`.
     - Status 2 gives `{ status: 'granted', types: HEALTH_DATA_TYPES }`.
  3. AC 3: unavailable makes `getWeek` reject with `HealthSourceError` (reason `unsupported`). Denied gives `permissionDenied`.
     Granted with all mocks `[]` gives `empty`, with 7 dated null days, `sleep: null`, `workouts: []`, `vo2Max: null`, and `readAt` = the clock ISO.
  4. AC 4: the statistics call arguments are `StepCount`, `['cumulativeSum']`, anchor `new Date(2026, 10, 27)`, `{ day: 1 }`, unit `count`, and end `new Date(2026, 11, 4)`.
     A missing bucket gives `steps: null`.
  5. AC 5, TZ `America/Santiago` with clock `new Date(2026, 8, 12, 12)`: `anchor.getHours()` is 0, and the 7 dates are consecutive.
  6. AC 6: the heart-rate query filter starts at `new Date(2026, 10, 26)`, with unit `count/min`. Samples on two days fill `heart` and `zone2Minutes`.
  7. AC 7: a running workout plus samples gives every `Workout` field. The query uses `ascending: false` and `limit: 0`.
  8. AC 8: the VO2 query uses `limit: 1`, `ascending: false`, unit `ml/(kg*min)`, and starts at `new Date(2026, 10, 3)`. `[]` gives `vo2Max: null`.
  9. AC 11: each `HistoryType` with fixtures gives the expected count. 0 gives `empty`. Denied gives `permissionDenied`.
  10. AC 12: `queryQuantitySamples` rejecting with `new Error('HKError 152 bpm')` makes `getWeek` reject. The error is an `Error` but not a `HealthSourceError`, with message `READ_FAILED`.
      The mock is called once (no retry). The same holds for `getRequestStatusForAuthorization` rejecting in `getAccess`.
  11. AC 13: `jest.spyOn(Linking, 'openSettings')` resolves, so it is called once. When it rejects, `openSettings()` does not throw and there is no unhandled rejection (`await Promise.resolve()`).
- [ ] Step 2: `CI=1 npx jest H/__tests__/healthkit-source.test.ts`. Expect FAIL.
- [ ] Step 3: Implement as above.
- [ ] Step 4: Expect PASS, and all of `CI=1 npx jest src/shared/health` passes. Commit `u5: HealthKitSource on the week contract`.

### Task 5: app.json

- [ ] Step 1: Under `expo.ios`, add `"bundleIdentifier": "dev.practice.healthdashboard"` and keep `icon`.
- [ ] Step 2: Append this to `expo.plugins`:

```json
["@kingstinct/react-native-healthkit", {
  "NSHealthShareUsageDescription": "Volo reads your steps, heart rate, sleep, workouts, distance and VO₂ max to estimate your health scores. It never writes to Apple Health.",
  "NSHealthUpdateUsageDescription": false,
  "background": false
}]
```

- [ ] Step 3: `npx expo config --type introspect --json | grep -c "com.apple.developer.healthkit\""`. Expect ≥1. Then check that `background-delivery` and `NSHealthUpdateUsageDescription` are absent.
- [ ] Step 4: `npx expo-doctor`. Expect pass. A network failure is an environment fault. Commit `u5: HealthKit plugin and iOS bundle id`.

### Task 6: Bundle proof and gates

- [ ] Step 1: Run the spec's verify line. Expect pass. It includes the Android export grep.
- [ ] Step 2: `npx expo export --platform ios --no-bytecode --output-dir .cache/export-ios`, then `grep -rlq HKQuantityTypeIdentifierStepCount .cache/export-ios`. Expect exit 0. Then `rm -rf .cache/export-ios`.
- [ ] Step 3: `npx expo lint`, `npx tsc --noEmit`, `CI=1 npx jest` (report the file count), and gate 4 `npx expo export --platform android --output-dir .cache/export` (delete it after).
- [ ] Step 4: `grep -rln "react-native-healthkit" src --exclude-dir=__tests__` lists only `H/healthkit-source.ts` and `H/healthkit-mapper.ts`.
  `grep -n "^import [^t].*react-native-healthkit" H/healthkit-mapper.ts` gives nothing (type-only). `grep -n "console\." H/healthkit-*.ts` gives nothing.
- [ ] Step 5: The PR body records:
  - The Android and iOS grep results.
  - The declared skip: "iOS runs in no gate. The owner checks it on the borrowed iPhone with a dev build (own signing team, HealthKit capability on the App ID): the sheet lists six reads, Today shows real data, a denied type renders as no value, and openSettings opens Volo in Settings."
  - That `package.json` and `app.json` are merge-protected, so the unit comes back blocked for signature.
