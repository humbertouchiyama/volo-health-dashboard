# u7 Health seam — Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** Extend the shared health seam with type choice, resting heart rate (no derived value),
past-data request, disconnect with a saved stopped flag, 7-night sleep presence, and counts from a
given date, on Health Connect, HealthKit and the fake.

**Architecture:** `HealthRepository` grows three methods and new fields; a new `connection-store.ts`
keeps two booleans in `expo-secure-store` and is injected into each source. The stopped flag is
enforced inside the sources. Library-free resting logic lives in `zone2.ts`.

**Tech Stack:** Expo SDK 58, TypeScript strict, `react-native-health-connect` 4.1.3,
`@kingstinct/react-native-healthkit` 16, `expo-secure-store` ~58, jest-expo.

**Spec:** `docs/adw/specs/2026-12-04-volo-v2-f1/07-health-seam.md` (its Interface section is binding).

## Global Constraints

- Production files (8, no more): `src/shared/health/{types,health-repository,health-connect-source,healthkit-source,fake-source,zone2,connection-store}.ts`, `app.json`.
- Test files may change where `tsc` points (literal fixes only outside `src/shared/health`).
- Comments: one terse line + spec ref; never multi-line rationale.
- No `console.`; no health value, flag or type list in an error message. Never `AsyncStorage`.
- Errors leaving a source: `HealthSourceError`, `Error(READ_FAILED)` or `Error(DISCONNECT_FAILED)` only.
- Dates are local `YYYY-MM-DD` via `local-date.ts` / `new Date(y, m, d)`; day counts via `Date.UTC` of parts.
- Every jest run in this plan is prefixed `TZ=America/Sao_Paulo CI=1`.
- Do not run `expo prebuild`; no device build (profile §4).

## Review Focus

1. Stopped + Health Connect not installed: `getAccess` returns `notInstalled`, not stopped (Task 4).
2. Refused reconnect before restart: sheet grants nothing, `getGrantedPermissions` still lists old grants → stays stopped (Task 4).
3. Disconnect on a fresh source: `initialize` runs before `revokeAllPermissions` (Task 4).
4. `since` on a skipped midnight (2018-11-04, Sao Paulo) and with a 23:30 clock: window and day count exact (Tasks 4, 5).
5. Week whose only data is a night 3 days ago: `sleep: null`, `sleepNights: 1`, `ok`, `getLastDataDate` = that wake date (Tasks 4, 5).

---

### Task 1: Connection store

**Files:**
- Create: `src/shared/health/connection-store.ts`
- Test: `src/shared/health/__tests__/connection-store.test.ts`

**Interfaces:**
- Produces: `ConnectionState`, `ConnectionStore`, `DEFAULT_CONNECTION`, `secureConnectionStore()`, `memoryConnectionStore(initial?)` exactly as the spec's Interface.

- [ ] **Step 1: Write the failing tests** (mock `expo-secure-store` as `{ getItemAsync: jest.fn(), setItemAsync: jest.fn(), AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7 }`)

```ts
test('AC 14 secure write stores JSON under health-connection', async () => {
  await secureConnectionStore().write({ stopped: true, pastDataAsked: false });
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('health-connection', '{"stopped":true,"pastDataAsked":false}', { keychainAccessible: 7 });
});
test.each([[null], ['not json'], ['{"stopped":"yes"}']])('AC 14 %p reads as default', async (raw) => {
  jest.mocked(SecureStore.getItemAsync).mockResolvedValue(raw);
  await expect(secureConnectionStore().read()).resolves.toEqual({ stopped: false, pastDataAsked: false });
});
test('AC 14 a SecureStore read error rejects', ...);       // getItemAsync rejects → read rejects
test('AC 14 a SecureStore write error rejects', ...);
test('AC 14 a stored state round-trips', ...);             // '{"stopped":true,"pastDataAsked":true}' → same object
test('memory store starts from initial and keeps writes', ...); // memoryConnectionStore({ stopped: true }) → { stopped: true, pastDataAsked: false }
```

- [ ] **Step 2: Run and see them fail** — `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health/__tests__/connection-store.test.ts`, Expected: FAIL, module not found.

- [ ] **Step 3: Implement `connection-store.ts`** — key `'health-connection'`, options `{ keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }` (as `create-labs-repository.ts`). `read` lets SecureStore errors reject; accepts only an object whose two fields are booleans, else `{ ...DEFAULT_CONNECTION }`. Memory store copies on read and write.

- [ ] **Step 4: Run and see them pass** — same command, Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/shared/health/connection-store.ts src/shared/health/__tests__/connection-store.test.ts
git commit -m "feat(health): connection store for stopped and past-data flags (u7 AC 14)"
```

### Task 2: Types and resting heart rate helpers

**Files:**
- Modify: `src/shared/health/types.ts` (lines 6–12, 32–44), `src/shared/health/zone2.ts` (lines 6, 26–31)
- Test: `src/shared/health/__tests__/zone2.test.ts`, `src/shared/health/__tests__/last-data-date.test.ts` (its `week()` literal gains `sleepNights: 0`)

**Interfaces:**
- Produces: spec types `HealthDataType` (7), `HEALTH_DATA_TYPES`, `PastData`, `HealthAccess`, `CountType`, `HealthWeek.sleepNights: number`, `DISCONNECT_FAILED`;
  `heartDay(samples: HeartRateSample[]): HeartDay | null` (now `restingBpm: null`);
  `withResting(days: ActivityDay[], readings: HeartRateSample[]): ActivityDay[]`.

- [ ] **Step 1: Write the failing tests** in `zone2.test.ts` (replace the AC 6 derived-resting tests)

```ts
test('Q1 heartDay never derives resting', () => {
  expect(heartDay(Array.from({ length: 40 }, (_, i) => sample(i, 50 + i)))?.restingBpm).toBeNull();
});
test('AC 8 withResting puts the latest reading of the local day on heart', () => {
  // days 2026-12-02 and 2026-12-03 with heart; readings 12-03 06:00 58, 12-03 09:00 56, 12-01 07:00 60
  expect(withResting(days, readings).map((d) => d.heart?.restingBpm)).toEqual([null, 56]);
});
test('AC 8 a reading at 23:30 local counts on that local day', ...); // Sao Paulo late evening, not the UTC date
test('AC 8 a day without heart samples stays heart null', ...);
test('AC 8 readings are rounded', ...);                          // 55.6 → 56
```

- [ ] **Step 2: Run and see them fail** — `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health/__tests__/zone2.test.ts`, Expected: FAIL.

- [ ] **Step 3: Implement** — types exactly as the spec's Interface; in `zone2.ts` delete `RESTING_MIN_SAMPLES` and the percentile; `withResting` groups by `toLocalDate(new Date(time))`, keeps max `time`, `Math.round`. Add `sleepNights: 0` to the `last-data-date.test.ts` literal.

- [ ] **Step 4: Run and see them pass** — `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health/__tests__/zone2.test.ts src/shared/health/__tests__/last-data-date.test.ts`, Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/shared/health/types.ts src/shared/health/zone2.ts src/shared/health/__tests__/zone2.test.ts src/shared/health/__tests__/last-data-date.test.ts
git commit -m "feat(health): resting heart rate type, drop derived resting (u7 Q1)"
```

### Task 3: Repository contract and FakeSource

**Files:**
- Modify: `src/shared/health/health-repository.ts:3-10`, `src/shared/health/fake-source.ts`
- Test: `src/shared/health/__tests__/fake-source.test.ts`

**Interfaces:**
- Consumes: Task 1 `memoryConnectionStore`, `ConnectionStore`; Task 2 types.
- Produces: the spec's `HealthRepository`; `new FakeSource({ scenario?, now?, store?, history?: 'recent' | 'long' })`.

- [ ] **Step 1: Write the failing tests** (`describe('u7 seam')`, `source = (o = {}) => new FakeSource({ store: memoryConnectionStore(), ...o })`)

```ts
test('AC 3 past data offered, then requested', async () => {
  const s = source();
  expect(await s.getAccess()).toEqual({ status: 'granted', types: HEALTH_DATA_TYPES, pastData: 'offered' });
  expect(await s.requestPastData()).toMatchObject({ pastData: 'requested' });
});
test('AC 2 requestAccess grants exactly the asked types', async () => {
  const s = source({ scenario: 'permissionDenied' });
  expect(await s.requestAccess(['steps', 'sleep'])).toEqual({ status: 'granted', types: ['steps', 'sleep'], pastData: 'offered' });
});
test('AC 13 ungranted types: count denied, week fields empty', async () => {
  const s = source(); await s.requestAccess(['steps']);
  expect(await s.getHistoryCount('sleep')).toEqual({ status: 'permissionDenied' });
  const { data } = (await s.getWeek({ age: 37 })) as { data: HealthWeek };
  expect(data.sleep).toBeNull(); expect(data.sleepNights).toBe(0); expect(data.workouts).toEqual([]);
  expect(data.days.every((d) => d.heart === null && d.zone2Minutes === null)).toBe(true);
  expect(data.days[6].steps).toBe(6482);
});
test('AC 1 AC 13 requestAccess([]) changes nothing', ...);      // after requestAccess(['steps']), [] → still ['steps']
test('AC 5 AC 6 disconnect stops reads; AC 7 requestAccess clears it', async () => {
  const s = source();
  await s.disconnect();
  expect(await s.getAccess()).toEqual({ status: 'denied', stopped: true });
  expect(await s.getWeek({ age: 37 })).toEqual({ status: 'permissionDenied' });
  expect(await s.getHistoryCount('steps')).toEqual({ status: 'permissionDenied' });
  expect((await s.requestAccess()).status).toBe('granted');
  expect((await s.getWeek({ age: 37 })).status).toBe('ok');
});
test('AC 13 sleepNights: ready 7, empty 0', ...);
test('AC 13 resting unchanged: today restingBpm 56; restingHeartRate count 30', ...);
test('AC 13 history long with since gives the artboard counts', async () => {
  const s = source({ history: 'long' });
  // since '2026-02-10': steps 612, workouts 148, heartRate 598, sleep 401, restingHeartRate 598, vo2Max { status: 'empty' }
  // no since: steps 30 (the 30-day numbers); pastData stays 'offered'
});
```

- [ ] **Step 2: Run and see them fail** — `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health/__tests__/fake-source.test.ts`, Expected: FAIL.

- [ ] **Step 3: Implement** — interface per spec (`requestAccess(types?)`, `requestPastData()`, `disconnect()`, `getHistoryCount(type: CountType, options?: { since?: string })`).
Fake keeps `granted: HealthDataType[] | null` (`null` = all seven); `requestAccess([])` returns `getAccess()` untouched; a non-empty request sets `granted` and writes `stopped: false`;
`disconnect` writes `{ stopped: true, pastDataAsked: false }` and resets `granted`; the stopped check runs after `notInstalled`/`updateRequired`.
`blank(week, granted)` empties ungranted fields per AC 13. Constants `HISTORY.restingHeartRate = 30`, `LONG_HISTORY = { steps: 612, workouts: 148, heartRate: 598, sleep: 401, restingHeartRate: 598, vo2Max: 0 }` used only when `history === 'long'` and `since` is given.
`buildWeek` adds `sleepNights: 7`; `emptyWeek` `sleepNights: 0`. The `importing` scenario hang stays on heartRate and sleep only.

- [ ] **Step 4: Run and see them pass** — same command, Expected: PASS (update old `granted` literals to seven types plus `pastData: 'offered'`).

- [ ] **Step 5: Commit**
```bash
git add src/shared/health/health-repository.ts src/shared/health/fake-source.ts src/shared/health/__tests__/fake-source.test.ts
git commit -m "feat(health): seam contract and fake: types, past data, disconnect, long history (u7)"
```

### Task 4: Health Connect source and Android permissions

**Files:**
- Modify: `src/shared/health/health-connect-source.ts` (`RECORD_TYPES` :45, `READS` :54, `getAccess`/`requestAccess` :77-89, `getWeek` :91-104, `getHistoryCount` :106, `readWeek` :126-162, `countHistory` :165-191, `readDailyGroups` :194, `toAccess` :238, `ReadType` :293), `app.json:25-32`
- Test: `src/shared/health/__tests__/health-connect-source.test.ts` (mock adds `revokeAllPermissions`; every `new HealthConnectSource(...)` at :172, :295, :315, :653 gets `store: memoryConnectionStore()`)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `new HealthConnectSource({ now?, store? })`, default store `secureConnectionStore()` created lazily.

- [ ] **Step 1: Write the failing tests**

```ts
test('AC 1 requestAccess asks only for the given reads', async () => {
  await source().requestAccess(['workouts', 'distance', 'restingHeartRate']);
  expect(hc.requestPermission).toHaveBeenCalledWith([
    { accessType: 'read', recordType: 'RestingHeartRate' },
    { accessType: 'read', recordType: 'ExerciseSession' },
    { accessType: 'read', recordType: 'Distance' },
  ]);
});
test('AC 1 no argument asks for all seven; [] asks nothing', ...);  // [] → requestPermission not called, resolves getAccess()
test('AC 7 returned access comes from getGrantedPermissions', ...);  // sheet returns [Steps]; getGrantedPermissions returns [Steps, SleepSession] → types ['steps', 'sleep']
test('AC 7 refused reconnect before restart stays stopped', async () => {
  const store = memoryConnectionStore({ stopped: true });
  hc.requestPermission.mockResolvedValue([]);
  hc.getGrantedPermissions.mockResolvedValue([{ accessType: 'read', recordType: 'Steps' }]);
  expect(await new HealthConnectSource({ now, store }).requestAccess()).toEqual({ status: 'denied', stopped: true });
  expect((await store.read()).stopped).toBe(true);
});
test('AC 7 a granting sheet clears stopped', ...);
test('AC 2 granted lists restingHeartRate and pastData offered', ...);
test('AC 4 requestPastData initializes, asks ReadHealthDataHistory once and saves', async () => {
  const store = memoryConnectionStore(); const s = new HealthConnectSource({ now, store });
  expect(await s.requestPastData()).toMatchObject({ status: 'granted', pastData: 'requested' });
  expect(hc.initialize.mock.invocationCallOrder[0]).toBeLessThan(hc.requestPermission.mock.invocationCallOrder[0]);
  expect(hc.requestPermission).toHaveBeenCalledWith([{ accessType: 'read', recordType: 'ReadHealthDataHistory' }]);
  expect(await store.read()).toEqual({ stopped: false, pastDataAsked: true });
});
test('AC 4 unavailable requestPastData rejects HealthSourceError', ...);
test('AC 4 a failed history request rejects READ_FAILED and saves nothing', ...);
test('AC 5 disconnect on a fresh source: save, initialize, then revoke', ...); // callOrder initialize < revokeAllPermissions; store { stopped: true, pastDataAsked: false }
test('AC 5 a failed flag save rejects DISCONNECT_FAILED without revoke', ...); // store.write rejects → revokeAllPermissions not called
test('AC 5 revoke failure rejects DISCONNECT_FAILED and stays stopped', ...); // then getWeek → permissionDenied, readRecords not called
test('AC 5 not installed: flag saved, no initialize, no revoke', ...);
test('AC 6 stopped: denied+stopped, no reads; notInstalled still wins', ...);
test('AC 6 a failing flag read rejects READ_FAILED in getWeek; a failing write in requestAccess too', ...);
test('AC 8 resting from RestingHeartRate records, latest per day', ...); // today 58 then 56 → days[6].heart.restingBpm 56; readRecords('RestingHeartRate') from weekStart
test('AC 8 restingHeartRate not granted: no RestingHeartRate read', ...);
test('AC 9 sleepNights counts wake dates over 7 days', ...);       // wakes today−6, today−3, today → 3; sleep read starts midnight(dates[0], -1)
test('AC 9 AC 10 only an old night: sleep null, sleepNights 1, ok, lastData kept', ...); // getLastDataDate() === wake date of that night
test('AC 11 since 2026-02-10 counts steps over that window', ...); // aggregateGroupByPeriod startTime new Date(2026, 1, 10)
test('AC 11 since on a skipped midnight, clock 23:30', ...);       // now new Date(2018, 10, 10, 23, 30), since '2018-11-04' → 7 day buckets, none before 11-04
test('AC 11 since after today: empty, no library call', ...);
test('AC 11 restingHeartRate count = distinct local dates', ...);
test('AC 12 old since whose read rejects retries over 30 days', ...); // first aggregate rejects, second (30-day range) resolves → ok; both reject → READ_FAILED
```

- [ ] **Step 2: Run and see them fail** — `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health/__tests__/health-connect-source.test.ts`, Expected: FAIL.

- [ ] **Step 3: Implement**
  - `RECORD_TYPES.restingHeartRate = 'RestingHeartRate'`; `READS` covers all seven.
  - `private async flags()` / `private async save(state)`: store errors → `Error(READ_FAILED)` (AC 6).
  - `getAccess`: availability → `ensureReady` → `flags().stopped` → `toAccess(await getGrantedPermissions(), state)` with `pastData: state.pastDataAsked ? 'requested' : 'offered'`.
  - `requestAccess(types = HEALTH_DATA_TYPES)`: `[]` → `getAccess()`; else ordered reads → `requestPermission`; if the sheet result holds none of them and stopped → `{ status: 'denied', stopped: true }`; if it holds any → save `stopped: false`; return `toAccess(await getGrantedPermissions(), state)`.
  - `getWeek` / `getHistoryCount`: inside `withFixedError`, stopped → `permissionDenied` before `getGrantedPermissions`.
  - `readWeek`: resting via `readAllRecords('RestingHeartRate', weekStart, end)` → `withResting(days, records.map((r) => ({ time: r.time, bpm: r.beatsPerMinute })))`; sleep from `midnight(dates[0], -1)`; `sleepNights` = wake dates in `dates`; `hasData ||= sleepNights > 0`.
  - `lastData` = later of `lastDataDate(data)` and the latest wake date in `dates` (AC 10).
  - `countHistory(type, now, since?)`: `const days = (Date.UTC(ty, tm, td) - Date.UTC(sy, sm, sd)) / 86_400_000 + 1`; `readDailyGroups` takes that `days`; on rejection with `days > 30` retry once with `since` unset (AC 12).
  - `disconnect`: `save` failure → `DISCONNECT_FAILED`; `availability()` null → `ensureReady()` + `revokeAllPermissions()`, failure → `DISCONNECT_FAILED`.
  - `requestPastData`: availability throw → `HealthSourceError`; `ensureReady`; request (failure → `READ_FAILED`, nothing saved); save `pastDataAsked: true`; `getAccess()`.
  - `app.json` `android.permissions` add `android.permission.health.READ_RESTING_HEART_RATE`, `android.permission.health.READ_HEALTH_DATA_HISTORY`.

- [ ] **Step 4: Run and see them pass** — same command, Expected: PASS (old "six reads" test becomes seven; `granted` literals gain `pastData`).

- [ ] **Step 5: Commit**
```bash
git add src/shared/health/health-connect-source.ts src/shared/health/__tests__/health-connect-source.test.ts app.json
git commit -m "feat(health): Health Connect type choice, history, disconnect, resting, 7 nights (u7)"
```

### Task 5: HealthKit source

**Files:**
- Modify: `src/shared/health/healthkit-source.ts` (`READS` :37, `getAccess`/`requestAccess` :75-83, `getWeek` :85-134, sleep query :103, `getHistoryCount` :136, `countHistory` :154, `toAccess` :225), `app.json` HealthKit usage string
- Test: `src/shared/health/__tests__/healthkit-source.test.ts` (`source()` at :41 gets `store: memoryConnectionStore()`; the AC 9 test at :248-257 expects `startDate: new Date(2026, 10, 26)`)

**Interfaces:**
- Consumes: Tasks 1–3. Produces: `new HealthKitSource({ now?, store? })`.

- [ ] **Step 1: Write the failing tests**

```ts
test('AC 1 READS include RestingHeartRate; requestAccess(["steps"]) asks all seven; [] asks nothing', ...);
test('AC 7 status evaluated before the stopped filter', ...);    // stopped store, status unnecessary → granted, stopped cleared; status shouldRequest → { denied, stopped: true }
test('AC 3 pastData notOffered; AC 4 requestPastData asks nothing', ...);
test('AC 5 AC 6 disconnect saves the flag only; stopped reads nothing', ...); // no query* call after
test('AC 6 a failing flag read rejects READ_FAILED', ...);
test('AC 8 resting from RestingHeartRate samples', ...);      // queryQuantitySamples('HKQuantityTypeIdentifierRestingHeartRate', { limit: 0, ascending: true, unit: 'count/min', filter: { date: window(6) } })
test('AC 9 sleep query covers 7 nights', ...);                 // filter.date.startDate new Date(2026, 10, 26) for the Dec 3 clock; sleepNights 3 for wakes Nov 27, Dec 1, Dec 3
test('AC 9 AC 10 only an old night: ok, sleep null, lastData kept', ...);
test('AC 11 since window, skipped-midnight since, since after today', ...);
```

- [ ] **Step 2: Run and see them fail** — `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health/__tests__/healthkit-source.test.ts`, Expected: FAIL.

- [ ] **Step 3: Implement** — same flag helpers as Task 4; `requestAccess` ignores `types` (`[]` → `getAccess()`), calls `requestAuthorization({ toRead: READS })`, then `this.access()` (raw HealthKit status) decides: `granted` clears stopped and returns all seven, else `{ status: 'denied', stopped: true }` when stopped;
`disconnect` saves only (failure → `DISCONNECT_FAILED`); sleep query `this.window(WEEK_DAYS)`; `sleepNights` from `toSleepNights(...).map(wakeDate)` within `dates`; resting via `toHeartSamples` + `withResting`;
lastData rule as Task 4; `countHistory(type, since?)` with the `Date.UTC` day count. Usage text: "Volo reads your steps, heart rate, resting heart rate, sleep, workouts, distance and VO₂ max to estimate your health scores. It never writes to Apple Health."

- [ ] **Step 4: Run and see them pass** — same command, Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/shared/health/healthkit-source.ts src/shared/health/__tests__/healthkit-source.test.ts app.json
git commit -m "feat(health): HealthKit resting heart rate, stop flag, 7 nights, since (u7)"
```

### Task 6: Typecheck consumers and run the unit's verify

**Files:**
- Modify (tests only): `src/features/connect/components/__tests__/connect-flow.test.tsx:121,152,178,392`, `src/shared/health-blocked/__tests__/blocked-view.test.tsx:292,299,320`, any other literal `tsc` names.

- [ ] **Step 1: Find breaks** — `npx tsc --noEmit`. Expected: errors only on `granted` literals missing `pastData` or `HealthWeek` literals missing `sleepNights`. An error in a production file outside the 8 is a design break: stop and report.
- [ ] **Step 2: Fix literals** — add `pastData: 'offered'` / `sleepNights: 7`; no behavior change.
- [ ] **Step 3: Run the spec's verify**

Run: the spec header's `verify:` command verbatim.
Expected: exit 0; every suite passes under `TZ=America/Sao_Paulo`; no `VERIFY` line.
- [ ] **Step 4: Commit**
```bash
git add src/features/connect/components/__tests__/connect-flow.test.tsx src/shared/health-blocked/__tests__/blocked-view.test.tsx
git commit -m "test: granted access carries pastData (u7)"
```
