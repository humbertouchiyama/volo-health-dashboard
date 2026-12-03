# u4 Health Connect steps Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** On Android, read 7 days of steps from Health Connect behind `HealthRepository`, with SDK
status, permission, settings button and a build-time switch back to `FakeSource`.

**Architecture:** `HealthConnectSource` (data layer) is the only importer of the library. A pure
mapper turns `aggregateGroupByPeriod` buckets into `StepsDay[]`. A factory picks the source; the hook
maps errors to safe copy; the screen shows the settings button when the source offers it.

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript, Jest (`jest-expo`), Testing Library,
`react-native-health-connect` 4.1.3.

**Spec:** `docs/adw/specs/2026-12-03-health-dashboard/04-health-connect-steps.md`

## Global Constraints

- H = `src/features/health/`. Library imports only under `H/data/`; mapper imports are type-only.
- Local dates only through u2's `toLocalDate` (`H/data/local-date.ts`); calendar steps with
  `new Date(y, m, d - i)`, never `- 24 * 3600 * 1000`, never a date cut from `toISOString()`.
- No `console.*` anywhere in `H/`. No error text that carries a count or record.
- Permission requested: exactly `{ accessType: 'read', recordType: 'Steps' }`. Nothing else.
- Comments: one terse line at most.
- Before any step, read u2's and u3's landed files: `H/types.ts`, `H/data/{health-repository,
  fake-source,local-date,repository-context}`, `H/hooks/use-summary.ts`,
  `H/components/{summary-screen,state-view}.tsx`, `src/app/_layout.tsx`, and u3's summary test.

## Review Focus

1. Today has no step record yet (early morning) → `steps: null`, week still shown (Task 2 test).
2. DST week: dates must stay consecutive calendar days (Task 2 DST test, AC 14, two time zones).
3. User denied twice, dialog no longer shows → `requestPermissions` resolves `false`, settings
   button is the way out (Task 4 test).
4. Native error text with technical detail must never reach the screen (Task 4 test).
5. Health Connect bucket with `COUNT_TOTAL` as a float (`6482.0`) → integer count (Task 1 test).

---

### Task 1: Error type, optional method, mapper

**Files:**
- Modify: `src/features/health/data/health-repository.ts`
- Create: `src/features/health/data/health-connect-mapper.ts`
- Test: `src/features/health/data/__tests__/health-connect-source.test.ts` (block `toStepDays`)

**Interfaces:**
- Consumes: `StepsDay` (u2 `H/types.ts`).
- Produces: `class HealthSourceError extends Error { readonly reason: 'notInstalled' | 'updateRequired' }`
  with the spec's two messages; `HealthRepository.openSettings?(): void`;
  `type StepDay = StepsDay & { hasData: boolean }`;
  `toStepDays(groups: AggregationGroupResult<'Steps'>[], dates: string[]): StepDay[]`.

- [ ] **Step 1: Write the failing tests** (bucket helper:
  `b(day, count, origins = ['com.app'])` → `{ startTime: `${day}T00:00`, endTime: …, result: { COUNT_TOTAL: count, dataOrigins: origins } }`)

```ts
const dates = ['2026-11-27','2026-11-28','2026-11-29','2026-11-30','2026-12-01','2026-12-02','2026-12-03'];
test('fills missing days with 0 and keeps date order', () => {
  const out = toStepDays([b('2026-12-03', 6482), b('2026-11-27', 7421)], dates);
  expect(out.map((d) => d.count)).toEqual([7421, 0, 0, 0, 0, 0, 6482]);
  expect(out.map((d) => d.date)).toEqual(dates);
  expect(out[1].hasData).toBe(false);
});
test('empty origins is no data; float counts round; outside buckets ignored', () => {
  const out = toStepDays([b('2026-12-02', 0, []), b('2026-12-03', 6482.0), b('2026-12-04', 99)], dates);
  expect(out[5]).toEqual({ date: '2026-12-02', count: 0, hasData: false });
  expect(out[6]).toEqual({ date: '2026-12-03', count: 6482, hasData: true });
});
test('HealthSourceError carries reason and safe message', () => {
  const e = new HealthSourceError('notInstalled');
  expect(e).toBeInstanceOf(Error);
  expect(e.message).toBe('Health Connect is not installed on this phone. Install it from the Play Store, then try again.');
  expect(new HealthSourceError('updateRequired').message).toBe('Install or update Health Connect from the Play Store, then try again.');
});
```

- [ ] **Step 2: Run** `CI=1 npx jest src/features/health/data/__tests__/health-connect-source.test.ts`
  Expected: FAIL, module or export not found.
- [ ] **Step 3: Implement** `HealthSourceError` (set `name = 'HealthSourceError'`), add the optional
  `openSettings?(): void` to the interface, and `toStepDays` in the mapper: index buckets by
  `startTime.slice(0, 10)`, map over `dates`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(health): add HealthSourceError and steps mapper`.

### Task 2: HealthConnectSource

**Files:**
- Create: `src/features/health/data/health-connect-source.ts`
- Test: `src/features/health/data/__tests__/health-connect-source.test.ts`

**Interfaces:**
- Consumes: Task 1; `toLocalDate`; library `getSdkStatus`, `initialize`, `getGrantedPermissions`,
  `requestPermission`, `aggregateGroupByPeriod`, `openHealthConnectSettings`, `SdkAvailabilityStatus`.
- Produces: `class HealthConnectSource implements HealthRepository`,
  `constructor(options?: { now?: () => Date })`, plus private `readDailySteps(days: number):
  Promise<StepDay[]>` that u5's `getStepsHistory` reuses.

- [ ] **Step 1: Mock the library at the top of the test file**

```ts
jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
  getSdkStatus: jest.fn(), initialize: jest.fn(), getGrantedPermissions: jest.fn(),
  requestPermission: jest.fn(), aggregateGroupByPeriod: jest.fn(), openHealthConnectSettings: jest.fn(),
}));
```

`beforeEach`: reset mocks; status 3, `initialize` → `true`, granted
`[{accessType:'read', recordType:'Steps'}]`, aggregate → `[]`.
`const now = () => new Date(2026, 11, 3, 15, 0)`.

- [ ] **Step 2: Write the failing tests**, one per spec AC:
  - `it.each([[1,'notInstalled'],[2,'updateRequired'],[0,'notInstalled']])` status `%i` rejects
    `HealthSourceError` with that `reason` from `getTodaySummary()` and from `requestPermissions()`;
    `initialize`, `getGrantedPermissions`, `aggregateGroupByPeriod` not called (AC 1).
  - two `getTodaySummary()` calls → `initialize` called once; a fresh source with `initialize` →
    `false` rejects `Error` (AC 2).
  - granted `[]` → `toEqual({ status: 'permissionDenied' })`, aggregate not called (AC 3).
  - buckets for 2026-11-27 (7421) and 2026-12-03 (6482): aggregate called once with

```ts
{ recordType: 'Steps',
  timeRangeFilter: { operator: 'between', startTime: new Date(2026, 10, 27).toISOString(), endTime: new Date(2026, 11, 4).toISOString() },
  timeRangeSlicer: { period: 'DAYS', length: 1 } }
```

    and the result `toEqual({ status: 'ok', data: { date: '2026-12-03', steps: 6482, stepsWeek, heartRate: [], sleep: null } })`
    where `stepsWeek` is `{ date, count }` for 11-27..12-03 with counts `[7421,0,0,0,0,0,6482]`
    and no `hasData` key (AC 4).
  - only the 11-27 bucket → `steps: null`, last count 0; all buckets with `dataOrigins: []` or none
    → `{ status: 'empty' }` (AC 5).
  - DST week (AC 14): `now = () => new Date(2026, 10, 3, 0, 30)` → the aggregate filter is
    `startTime: new Date(2026, 9, 28).toISOString()`, `endTime: new Date(2026, 10, 4).toISOString()`,
    and the `stepsWeek` dates are exactly `2026-10-28` to `2026-11-03`, seven consecutive days.
  - `requestPermissions()`: `requestPermission` called with exactly
    `[{ accessType: 'read', recordType: 'Steps' }]`; returns that → `true`; returns `[]` → `false`.
    `openSettings()` calls `openHealthConnectSettings` once (AC 6).
  - aggregate rejects `new Error('x')` → `getTodaySummary()` rejects (AC 7).
- [ ] **Step 3: Run** `CI=1 npx jest src/features/health/data/__tests__/health-connect-source.test.ts`.
  Expected: FAIL, `HealthConnectSource` not found.
- [ ] **Step 4: Implement.** `ensureReady()`: status check before `initialize`; memoise the
  `initialize` promise on the instance, reset it on rejection or `false`. Status other than 2 or 3
  is `notInstalled`. `readDailySteps(days)`: build `dates` oldest first from `now()` with
  `toLocalDate(new Date(y, m, d - i))`; one `aggregateGroupByPeriod`; `toStepDays`. Summary: `empty`
  when no day `hasData`; `steps` = today's `hasData ? count : null`; strip `hasData`.
- [ ] **Step 5: Run** the same command, then
  `bash -c 'for z in America/New_York Pacific/Kiritimati; do TZ=$z CI=1 npx jest src/features/health/data/__tests__/health-connect-source.test.ts || exit 1; done'`.
  Expected: PASS in both zones.
- [ ] **Step 6: Commit** `feat(health): read steps from Health Connect`.

### Task 3: Source selection switch

**Files:**
- Create: `src/features/health/data/create-health-repository.ts`
- Modify: `src/app/_layout.tsx` (the line that builds the repository)
- Test: `src/features/health/data/__tests__/health-connect-source.test.ts` (block `createHealthRepository`)

**Interfaces:**
- Consumes: `HealthConnectSource` (Task 2), `FakeSource` (u2).
- Produces: `createHealthRepository(os: string = Platform.OS, source: string | undefined =
  process.env.EXPO_PUBLIC_HEALTH_SOURCE): HealthRepository`.

- [ ] **Step 1: Write the failing test** (AC 8)

```ts
test.each([['android', undefined, HealthConnectSource], ['android', 'fake', FakeSource],
  ['ios', undefined, FakeSource], ['web', '', FakeSource]])('%s/%s', (os, src, Cls) => {
  expect(createHealthRepository(os, src)).toBeInstanceOf(Cls);
});
```

- [ ] **Step 2: Run** the source test. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the factory. Keep `process.env.EXPO_PUBLIC_HEALTH_SOURCE` as a literal
  member expression (Expo's babel plugin only inlines that form). Comparison is exact `'fake'`.
- [ ] **Step 4: Wire it.** In `src/app/_layout.tsx` replace the `new FakeSource()` construction with
  `createHealthRepository()`, keeping u3's stable-instance pattern (`useState(() => …)` or module
  constant, whichever u3 used). Drop the now unused `FakeSource` import.
- [ ] **Step 5: Run** the source test, `npx tsc --noEmit` and AC 13's grep. Expected: PASS, exit 0.
- [ ] **Step 6: Commit** `feat(health): select Health Connect or fake source`.

### Task 4: Error copy and settings button

**Files:**
- Modify: `src/features/health/hooks/use-summary.ts`
- Modify: `src/features/health/components/summary-screen.tsx`
- Test: `src/features/health/components/__tests__/summary-screen.test.tsx`

**Interfaces:**
- Consumes: `HealthSourceError`, `HealthRepository.openSettings?` (Task 1); u3's provider wrapper
  and query-client helper in the existing test.
- Produces: u3's exported `toErrorMessage(error: unknown): string` in `use-summary.ts`, extended (u6,
  u7 import it); `permissionDenied` variant gains `openSettings?(): void`.

- [ ] **Step 1: Write the failing tests** in u3's file, reusing its render helper. Stub:
  `const stub = (over: Partial<HealthRepository>): HealthRepository => ({ getTodaySummary: jest.fn(), requestPermissions: jest.fn(async () => false), ...over })`.
  - `getTodaySummary` rejects `new HealthSourceError('notInstalled')` → its message visible, the
    retry button visible.
  - rejects `new Error('raw native text')` → u3's generic copy visible;
    `queryByText(/raw native text/)` is null.
  - resolves `{status:'permissionDenied'}` with `openSettings: jest.fn()` → press
    `Open Health Connect settings` → called once.
  - `new FakeSource({ scenario: 'permissionDenied' })` → `queryByText('Open Health Connect settings')` is null.
  - with the stub, pressing `Allow access` while `requestPermissions` resolves `false` still shows
    the settings button (Review Focus 3).
- [ ] **Step 2: Run** `CI=1 npx jest src/features/health/components/__tests__/summary-screen.test.tsx`.
  Expected: the new cases FAIL; u3's cases still pass.
- [ ] **Step 3: Implement.** Extend u3's `toErrorMessage`: `instanceof HealthSourceError` →
  `error.message`; otherwise u3's generic string, unchanged. Do not add a second function. In `permissionDenied`, add `openSettings` only when
  `repository.openSettings` exists (bind it). The screen renders the ghost button only when
  `openSettings` is set; if u3 already renders that button unwired, wire it and make it conditional.
- [ ] **Step 4: Run** the same command. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(health): Health Connect error copy and settings button`.

### Task 5: Android config and final gates

**Files:**
- Modify: `app.json` (`expo.android` only)

- [ ] **Step 1: Edit `expo.android`**: add `"permissions": ["android.permission.health.READ_STEPS"]`,
  `"allowBackup": false`, `"blockedPermissions": ["android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.WRITE_EXTERNAL_STORAGE"]`. Leave plugins and `minSdkVersion` as they are.
  Never run `expo prebuild` in the worktree.
- [ ] **Step 2: Run** AC 10's `node -e …` command from the spec. Expected: exit 0.
- [ ] **Step 3: Run** the AC 11 greps. Expected: both exit 0 (no library import outside `H/data/`,
  no `console.*` in `H/`).
- [ ] **Step 4: Run gates**: `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`,
  `npx expo export --platform android --output-dir .cache/export` (then delete `.cache/export`),
  `npx expo-doctor` (network failure is an environment fault). Expected: all exit 0.
- [ ] **Step 5: Run the spec's `verify:` command verbatim.** Expected: exit 0.
- [ ] **Step 6: Commit** `feat(health): Health Connect steps permission and backup off`.
  The PR body lists the spec's "Not gated" phone checks as a declared skip.
