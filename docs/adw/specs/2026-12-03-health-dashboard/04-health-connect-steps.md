```yaml
unit: u4
intent: health-dashboard
depth: D3
packaging: chain A / sub-PR 4
after: [u3]
verify: bash -c 'a=src/features/health/data/__tests__/health-connect-source.test.ts; b=src/features/health/components/__tests__/summary-screen.test.tsx; for f in "$a" "$b"; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest "$a" "$b" && grep -q "android.permission.health.READ_STEPS" app.json && npx tsc --noEmit'
merge: hold
```

# u4 — Health Connect source: SDK status, permission, steps, settings button

H = `src/features/health/`. Library: `react-native-health-connect` 4.1.3, API read from
`node_modules` (`lib/typescript/index.d.ts`, Android `HealthConnectManager.kt`, `ReactStepsRecord.kt`).

## Problem

After u3 the app shows only `FakeSource` data. On Android it must read real steps from Health
Connect, handle "not installed", "needs update" and "permission denied", and give a way out when
Android stops showing the permission dialog (the mockup's "Open Health Connect settings" button).
The demo must still work if Health Connect blocks us (D2), so a switch selects `FakeSource`.

## Design

Facts from the library that shape the design:

- Every call except `getSdkStatus` rejects with "client is not initialized" until `initialize()`
  resolved. `getSdkStatus` returns 1 unavailable, 2 provider update required, 3 available.
- Reads without permission throw a `SecurityException`; `getGrantedPermissions()` lets us check first.
- `aggregateGroupByPeriod` converts the filter's instants to the **device's local time** and slices by
  calendar `DAYS`; each bucket's `startTime` is a zone-less local string (`2026-12-03T00:00`).
  Days without records may have no bucket, or a bucket with `COUNT_TOTAL: 0` and `dataOrigins: []`.
- On iOS and web every library call throws; importing it does not.

Approaches for the 7-day steps (all `aggregateRecord`-family, D2):

1. **Chosen: one `aggregateGroupByPeriod` call**, period `DAYS`, length 1, from local midnight six
   days ago to next local midnight. One bridge call, one read-quota hit; the native side does the
   local-day slicing, so DST days are 23 or 25 hours without JS arithmetic. The date comes from the
   bucket's local `startTime` (first 10 chars), never from `toISOString()`.
2. Rejected: seven `aggregateRecord` calls with JS-built midnights. Simpler mocks, but 7 calls (30 in
   u5's history) and seven chances to cut a day wrong.
3. Rejected: `readRecords('Steps')` and sum in JS. D2 forbids it: totals must be de-duplicated
   across apps by Health Connect.

Other choices:

- **Unavailable SDK** rejects with `HealthSourceError` (our class, safe message). The hook shows its
  message in the error state; any other rejection shows u3's generic copy (no raw native text).
- **Settings button:** `openSettings?(): void` is an optional repository method. `HealthConnectSource`
  implements it; `FakeSource` (u2, not touched) does not, so the button is hidden in the fake demo.
  Rejected: a required method (forces a no-op into `FakeSource`, outside this cut).
- **Dev switch:** build-time env `EXPO_PUBLIC_HEALTH_SOURCE`, read in a new factory file, not in
  `repository-context.tsx`, so the provider and UI tests never load the native library.
  Rejected: a runtime toggle in the UI (needs Zustand and a settings screen; not asked).

## Change

### `H/data/health-repository.ts`

```ts
export class HealthSourceError extends Error {
  constructor(readonly reason: 'notInstalled' | 'updateRequired');  // message from the table below
}
// HealthRepository gains: openSettings?(): void;
```

| reason | message |
|---|---|
| `notInstalled` | `Health Connect is not installed on this phone. Install it from the Play Store, then try again.` |
| `updateRequired` | `Install or update Health Connect from the Play Store, then try again.` |

On API 28-33 a missing provider also returns 2 (connect-client 1.1.0), so the status 2 copy covers both.

### `H/data/health-connect-source.ts`

`class HealthConnectSource implements HealthRepository`, `constructor(options?: { now?: () => Date })`.

- `ensureReady()` (private, every public read and request): `getSdkStatus()`; 1 → reject
  `notInstalled`, 2 → `updateRequired`, any value other than 3 → `notInstalled`. Then
  `initialize()` once per instance (memoised promise; cleared on failure). `false` →
  reject `Error('Could not connect to Health Connect.')`.
- `getTodaySummary()`: `ensureReady`; `getGrantedPermissions()` has no `{accessType:'read',
  recordType:'Steps'}` → `{status:'permissionDenied'}` with no read. Else `readDailySteps(7)` and:
  every day without data → `{status:'empty'}`; otherwise `ok` with `date = toLocalDate(now)`,
  `stepsWeek`, `steps` (today's count, `null` when today has no data), `heartRate: []`, `sleep: null`.
- `readDailySteps(days: number): Promise<StepDay[]>` (private; u5's `getStepsHistory` reuses it):
  one `aggregateGroupByPeriod({recordType:'Steps', timeRangeFilter:{operator:'between', startTime,
  endTime}, timeRangeSlicer:{period:'DAYS', length:1}})`. `startTime` = local 00:00 of `now` minus
  `days-1` calendar days, `endTime` = local 00:00 of the next day, both `.toISOString()`.
- `requestPermissions()`: `ensureReady`; `requestPermission([{accessType:'read', recordType:'Steps'}])`
  exactly; resolves whether the result contains that permission.
- `openSettings()`: `openHealthConnectSettings()`.
- No `console.*`. Native rejections propagate unchanged (the hook never shows their text).

### `H/data/health-connect-mapper.ts`

Pure, type-only library imports. `toStepDays(groups: AggregationGroupResult<'Steps'>[], dates:
string[]): StepDay[]` where `StepDay = StepsDay & { hasData: boolean }`. A bucket belongs to
`startTime.slice(0, 10)`; `hasData` = a bucket exists with `dataOrigins.length > 0`; `count` =
`Math.round(COUNT_TOTAL)` or 0. Output follows `dates` (oldest first); buckets outside are ignored.
The source strips `hasData` before returning `stepsWeek`. Dates come from u2's `toLocalDate`
with calendar-day steps (`new Date(y, m, d - i)`).

### `H/data/create-health-repository.ts` (new)

```ts
export function createHealthRepository(
  os: string = Platform.OS,
  source: string | undefined = process.env.EXPO_PUBLIC_HEALTH_SOURCE, // static access, Expo inlines it
): HealthRepository;
```

Not `android` → `new FakeSource()`. `android` and `source === 'fake'` → `new FakeSource()`.
Otherwise `new HealthConnectSource()`. Use: `EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start`, or the
line in `.env.local`; release builds inline the value at build time. `src/app/_layout.tsx`
(u3) replaces its `new FakeSource()` with `createHealthRepository()`, kept stable across renders.

### Hook and screen

- `H/hooks/use-summary.ts`: extends u3's exported `toErrorMessage(error: unknown): string` (u6, u7
  reuse it): `HealthSourceError` → its message; else u3's generic copy, unchanged. `permissionDenied` gains
  `openSettings?(): void`, set only when the repository has `openSettings`.
- `H/components/summary-screen.tsx`: in permission denied, the ghost button
  `Open Health Connect settings` renders only when `openSettings` is set and calls it.

### `app.json` (`expo.android`)

`"permissions": ["android.permission.health.READ_STEPS"]`, `"allowBackup": false` (D8),
`"blockedPermissions": ["android.permission.READ_EXTERNAL_STORAGE",
"android.permission.WRITE_EXTERNAL_STORAGE"]` (template leftovers). Owner change on PR #8: `SYSTEM_ALERT_WINDOW` is also
blocked; the debug manifests declare it themselves.

## Acceptance criteria

`S` = `CI=1 npx jest src/features/health/data/__tests__/health-connect-source.test.ts` passes,
with the library mocked by `jest.mock` in that file. `U` = `CI=1 npx jest
src/features/health/components/__tests__/summary-screen.test.tsx` passes.

- AC 1 (`S`): status 1 rejects `HealthSourceError` reason `notInstalled`, status 2 `updateRequired`,
  each with the table's message, for both `getTodaySummary` and `requestPermissions`; `initialize`,
  `getGrantedPermissions` and `aggregateGroupByPeriod` are not called.
- AC 2 (`S`): `initialize` runs once over two calls; resolving `false` rejects.
- AC 3 (`S`): Steps read not granted → `{status:'permissionDenied'}`; no aggregate call.
- AC 4 (`S`): with `now` = 2026-12-03 15:00 local, the one aggregate call has `startTime` =
  `new Date(2026,10,27).toISOString()`, `endTime` = `new Date(2026,11,4).toISOString()`, slicer
  `{period:'DAYS', length:1}`; result `ok`, `date` `2026-12-03`, 7 days 2026-11-27..2026-12-03,
  a missing bucket is `count: 0`, `steps` = today's count, `heartRate: []`, `sleep: null`.
- AC 5 (`S`): no bucket for today but data earlier → `steps: null`, last day `count: 0`. No
  `dataOrigins` in any of the 7 days → `{status:'empty'}`.
- AC 6 (`S`): `requestPermissions` sends exactly `[{accessType:'read', recordType:'Steps'}]`;
  resolves `true` when returned, `false` on `[]`. `openSettings` calls `openHealthConnectSettings`.
- AC 7 (`S`): aggregate rejection rejects `getTodaySummary`.
- AC 8 (`S`): `createHealthRepository('android', undefined)` is a `HealthConnectSource`;
  `('android','fake')`, `('ios', undefined)` and `('web','')` are `FakeSource`.
- AC 9 (`U`): a stub rejecting `HealthSourceError('notInstalled')` shows its message and retry; a
  plain `Error('raw native text')` shows the generic copy, not `raw native text`. Permission denied
  with a stub that has `openSettings`: pressing `Open Health Connect settings` calls it once;
  with `FakeSource({scenario:'permissionDenied'})` the button is absent.
- AC 10: `node -e "const a=require('./app.json').expo.android;process.exit(a.allowBackup===false&&JSON.stringify(a.permissions)==='[\"android.permission.health.READ_STEPS\"]'&&a.blockedPermissions.includes('android.permission.WRITE_EXTERNAL_STORAGE')&&a.blockedPermissions.includes('android.permission.READ_EXTERNAL_STORAGE')?0:1)"` exits 0.
- AC 11: `bash -c '! grep -rln "react-native-health-connect" src | grep -v "^src/features/health/data/"'`
  and `bash -c '! grep -rnE "console\.(log|info|warn|error|debug)" src/features/health'` exit 0.
- AC 12: `npx tsc --noEmit` and `npx expo lint` exit 0.
- AC 13: `bash -c 'grep -q "createHealthRepository()" src/app/_layout.tsx && ! grep -q "new FakeSource" src/app/_layout.tsx'` exits 0.
- AC 14: `bash -c 'for z in America/New_York Pacific/Kiritimati; do TZ=$z CI=1 npx jest src/features/health/data/__tests__/health-connect-source.test.ts || exit 1; done'`
  exits 0. Its DST case: `now` = `new Date(2026, 10, 3, 0, 30)` gives dates 2026-10-28..2026-11-03,
  `startTime` = `new Date(2026, 9, 28).toISOString()`, `endTime` = `new Date(2026, 10, 4).toISOString()`.

## Not gated (owner, on the phone)

After merge of u4 and u5: `npx expo prebuild --platform android --clean`, then rebuild. Then check:
the permission dialog appears and lists Steps; deny twice → the settings button opens Health Connect;
after granting there, "Allow access" reaches ready (no auto-refresh on return); totals match the
Health Connect app for today and the week; with Health Connect absent (Android 13 or older) the
"Install or update Health Connect" message shows (status 2 there). "Today" is the phone's time zone. The privacy-policy screen is not built.

## Out of scope

Heart rate, sleep, history (u5). Play Store link for "not installed". Refetch on app focus.
