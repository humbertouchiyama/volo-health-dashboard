```yaml
unit: u7
intent: volo-v2-f1
depth: D3
packaging: chain A / sub-PR 7
after: [u1]
verify: bash -c 'f=src/shared/health/__tests__/connection-store.test.ts; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; TZ=America/Sao_Paulo CI=1 npx jest src/shared src/features && node -e "const a=require(\"./app.json\").expo.android;for(const p of [\"READ_RESTING_HEART_RATE\",\"READ_HEALTH_DATA_HISTORY\"].map(s=>\"android.permission.health.\"+s))if(!a.permissions.includes(p)||(a.blockedPermissions||[]).includes(p)){console.error(\"VERIFY \"+p);process.exit(1)}" && grep -q "resting heart rate" app.json && ! grep -rnE "console\.|AsyncStorage" src/shared/health --exclude-dir=__tests__ && npx tsc --noEmit'
merge: hold
```

**Q8 — u7 builds after u1:** yes (decided; both edit `blocked-view.test.tsx` and other feature tests).

# u7 Health data layer: type choice, past data, disconnect, 7-night sleep

Designs (numbers and states only, no pixels): `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/`
`ConnectChoose.png` (six types incl. Resting heart rate), `ConnectDone.png` (Allow past data, 30-day
counts), `ConnectIOSDone.png` (counts since February), `ConnectManage.png` / `ConnectIOSManage.png`
(ALLOWED per type, past data row, disconnect, DATA SEEN), `StatePartial.png` (SLEEP · LAST 7 NIGHTS).

## Owner answers

- **Q1** — Request the real resting heart rate permission, NO derived fallback: the 10th-percentile
  resting value goes. Distance travels under the Workouts switch (it stays its own `HealthDataType`;
  u8 maps the Workouts row to `workouts` + `distance`).
- **Q3** — Android Disconnect revokes Health Connect grants and saves a stopped flag; iOS saves the
  flag only. Reconnect = grant again. Revocation fully applies after an app restart.
- **Q4** — No "delete imported activity": disconnect deletes nothing (Volo stores no activity).
- **Q6** — Done/import counts reach back to the first blood test (iOS; Android once past data is
  allowed). Here: the count takes a start date; Health Connect itself limits what an app without the
  history permission sees, so the seam does not clamp by permission.
- **Q7** — No sleep data keeps plan and sessions; here only the 7-night presence the Sleep tab needs.

## Problem

v2's seam cannot serve u8–u11: `requestAccess()` always asks for all reads
(`health-connect-source.ts:54`), there is no resting heart rate type (`types.ts:6`; resting is
derived in `zone2.ts` `heartDay`), no history permission (`app.json:25`), no disconnect, no saved
state, counts are fixed to 30 days (`health-connect-source.ts:56`, `healthkit-source.ts:46`), and
the week reads only last night's sleep (`health-connect-source.ts:136`, `healthkit-source.ts:103`).

## Design

**Chosen:** extend `HealthRepository` in place (one seam for all consumers), and keep two booleans
(`stopped`, `pastDataAsked`) in a new `connection-store.ts` on `expo-secure-store`, injected into
each source (`FakeSource` gets an in-memory store). The stopped flag is applied inside the sources,
so every consumer sees "stopped" through the existing access/read results.

**Library finding (react-native-health-connect 4.1.3, and 5.0.0 published today):**
`PermissionUtils.mapPermissionResult` never reports `ReadHealthDataHistory`, so neither
`requestPermission` nor `getGrantedPermissions` can tell whether past data was granted, and there
is no feature-status call. The seam therefore reports `requested` (asked once, outcome unknowable)
instead of `granted`, and cannot detect a Health Connect without the feature (Android always
`offered` until asked). u9's C1 "granted" and u11's "granted" map to `requested`.

Rejected:
- A new `HealthAccess` status `stopped`: breaks `use-health-access.ts:61` (`BlockedKind`) and pushes
  the unit past 8 production files. An optional `stopped: true` on `denied` is additive.
- Moving `restingBpm` from `HeartDay` to `ActivityDay`: correct when Heart rate is off and Resting
  is on, but touches `use-today.ts` and `use-activity.ts` (10 files). Accepted gap: with Heart
  rate off, resting is not shown (`heart` stays `null` without heart rate samples).
- Replacing `distance` with `restingHeartRate`: u8 and u11 already map Workouts to two types.
- Patching the library natively (patch-package) to read the history grant: new dependency,
  native code, blast-radius paths; out of a data-seam unit.
- `AsyncStorage` or SQLite for the flag: forbidden (§16 #3) or overkill for two booleans.
- A separate "sleep presence" method: one more read and query key; a field on the week is free.

## Interface (binding for u8–u11)

```ts
// types.ts
export type HealthDataType = 'steps' | 'heartRate' | 'restingHeartRate' | 'sleep' | 'workouts' | 'distance' | 'vo2Max';
export const HEALTH_DATA_TYPES: HealthDataType[] = ['steps', 'heartRate', 'restingHeartRate', 'sleep', 'workouts', 'distance', 'vo2Max'];
export type PastData = 'notOffered' | 'offered' | 'requested';
export type HealthAccess =
  | { status: 'notInstalled' } | { status: 'updateRequired' } | { status: 'unsupported' }
  | { status: 'denied'; stopped?: true }
  | { status: 'granted'; types: HealthDataType[]; pastData: PastData };
export type HistoryType = 'steps' | 'workouts' | 'heartRate' | 'sleep' | 'vo2Max'; // unchanged
export type CountType = HistoryType | 'restingHeartRate';
export type HealthWeek = { /* v2 fields */ sleepNights: number }; // 0..7
export const DISCONNECT_FAILED = "Couldn't disconnect. Try again.";

// health-repository.ts
export interface HealthRepository {
  getAccess(): Promise<HealthAccess>;
  requestAccess(types?: readonly HealthDataType[]): Promise<HealthAccess>;
  requestPastData(): Promise<HealthAccess>;
  disconnect(): Promise<void>;
  getWeek(options: { age: number | null }): Promise<HealthWeekResult>;
  getHistoryCount(type: CountType, options?: { since?: string }): Promise<RepositoryResult<number>>;
  openSettings(): Promise<void>;
  getLastDataDate(): string | null;
}

// connection-store.ts
export type ConnectionState = { stopped: boolean; pastDataAsked: boolean };
export type ConnectionStore = { read(): Promise<ConnectionState>; write(state: ConnectionState): Promise<void> };
export const DEFAULT_CONNECTION: ConnectionState; // both false
export function secureConnectionStore(): ConnectionStore;
export function memoryConnectionStore(initial?: Partial<ConnectionState>): ConnectionStore;

// fake-source.ts
new FakeSource({ scenario?, now?, store?, history?: 'recent' | 'long' }); // 'long' = artboard counts
```

Sources take `{ now?, store? }`; `HealthConnectSource` and `HealthKitSource` default to
`secureConnectionStore()`, `FakeSource` to `memoryConnectionStore()`. No factory changes. The
Fake's `history` option is independent of `pastData`; consumers wire it to their own scenario flag
(`scenario.ts` is theirs).

## Change

- `app.json`: add `android.permission.health.READ_RESTING_HEART_RATE` and
  `android.permission.health.READ_HEALTH_DATA_HISTORY`; HealthKit usage text adds "resting heart rate".
- `zone2.ts`: `heartDay` returns `restingBpm: null` (derived value and `RESTING_MIN_SAMPLES` removed);
  new `withResting(days, readings)` writes each date's latest reading into `heart.restingBpm`.
- Android: `RestingHeartRate` record type; Workouts implies nothing in the source (u8 passes both).
- iOS: `HKQuantityTypeIdentifierRestingHeartRate` joins `READS`; existing installs see `denied`
  until asked again (HealthKit status becomes "should request").
- Sleep reads cover the 7-day window (plus the evening before day 1); last-night picking is unchanged.

## Acceptance criteria

- **AC 1** Android `requestAccess(types)` asks for exactly the reads of `types` (deduped,
  `HEALTH_DATA_TYPES` order); no argument asks for all seven. iOS ignores `types` and asks for the
  full `READS`. On both, `[]` shows no sheet and resolves `getAccess()`.
- **AC 2** `granted.types` is all seven unless a subset was granted: Android lists every granted read
  in `HEALTH_DATA_TYPES` order (incl. `restingHeartRate`); iOS reports all seven; Fake reports the
  types of its last `requestAccess(types)` (all seven before one).
- **AC 3** `pastData`: Android `offered` until `requestPastData` runs, then `requested`; iOS
  `notOffered`; Fake `offered` then `requested`.
- **AC 4** Android `requestPastData` runs `ensureReady()` (so `initialize` precedes the request on a
  fresh source), calls `requestPermission([{ accessType: 'read', recordType: 'ReadHealthDataHistory' }])`
  once, saves `pastDataAsked: true`, resolves `getAccess()`. iOS asks nothing and resolves
  `getAccess()`. Unavailable rejects `HealthSourceError`; a library failure rejects `READ_FAILED` and
  saves nothing.
- **AC 5** `disconnect` saves `{ stopped: true, pastDataAsked: false }` first; a failed save rejects
  `DISCONNECT_FAILED` and revokes nothing. Then Android runs `ensureReady()` and calls
  `revokeAllPermissions` once (both skipped when Health Connect is unavailable); a failed revoke
  rejects `DISCONNECT_FAILED` and the flag stays saved. iOS and Fake save only.
- **AC 6** While stopped: `getAccess` resolves `{ status: 'denied', stopped: true }` (unavailable
  statuses win); `getWeek` and `getHistoryCount` resolve `permissionDenied` with no read, aggregate
  or query call. A flag read or write that fails inside any method other than `disconnect` rejects
  `Error(READ_FAILED)`.
- **AC 7** Reconnect. Android: after the sheet, `stopped` is cleared only when the sheet's own result
  holds at least one asked read; the returned access is then built from `getGrantedPermissions()`
  (full granted list). A sheet that grants nothing keeps `stopped` and resolves `{ status: 'denied',
  stopped: true }`, even while `getGrantedPermissions` still lists pre-restart grants. iOS: after
  `requestAuthorization`, HealthKit status is evaluated first; `granted` clears `stopped`, else it stays.
- **AC 8** Resting: with `restingHeartRate` granted, `days[i].heart.restingBpm` is the latest resting
  reading on that local date (rounded), `null` without one; heart rate samples never set it (named
  test "Q1 heartDay never derives resting"). Not granted → no resting read.
- **AC 9** `sleepNights` = distinct local wake dates in the week's 7 dates. Android reads sleep from
  `midnight(dates[0], -1)`; iOS queries `window(WEEK_DAYS)` (Dec 3 clock → `startDate new Date(2026,
  10, 26)`). `week.sleep` picks the same night as v2. Sleep alone with nights > 0 → `ok`.
- **AC 10** `getLastDataDate` after a week read is the latest of `lastDataDate(week)` and the latest
  wake date in the window; a week whose only data is an older night keeps that night's date, never
  `null` (both sources).
- **AC 11** `getHistoryCount(type, { since })` counts from local midnight of `since` to the end of
  today with v2's per-type rules; the day count comes from `Date.UTC` of the date parts (DST-safe,
  also on a skipped midnight); no `since` keeps the last 30 local days; `since` after today resolves
  `empty` with no read. `restingHeartRate` counts distinct local dates with a reading.
- **AC 12** Android: a count whose `since` is more than 29 days back and whose read rejects (past
  data refused) retries once over the last 30 days; a second failure rejects `READ_FAILED`.
  Device check: the owner confirms on the phone whether such a read rejects or returns short.
- **AC 13** Fake: ready week `sleepNights: 7`, empty week `0`; resting unchanged (Today `RHR 56`);
  `restingHeartRate` count 30. Ungranted type after `requestAccess(subset)`: its count resolves
  `permissionDenied` and its week fields are empty (steps `null`; heart rate → `heart` and
  `zone2Minutes` `null`; resting → `restingBpm` `null`; sleep → `sleep` `null`, `sleepNights` 0;
  workouts → `[]`). `requestAccess([])` changes nothing. `history: 'long'` with `since` counts steps
  612, workouts 148, heartRate 598, sleep 401, restingHeartRate 598, vo2Max `empty` (ConnectIOSDone);
  otherwise the 30-day numbers.
- **AC 14** Store: `secureConnectionStore` reads/writes one SecureStore key `health-connection` as JSON
  with `keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; a missing or malformed value reads
  `DEFAULT_CONNECTION`; a SecureStore read or write error rejects. Only the two booleans are stored.
- **AC 15** `app.json` lists both new permissions under `android.permissions` and not in
  `blockedPermissions`; the HealthKit usage text contains "resting heart rate".
- **AC 16** Tests run under `TZ=America/Sao_Paulo`, incl. a late-evening clock (23:30) and a `since`
  on a skipped midnight (2018-11-04). No `console.` or `AsyncStorage` in `src/shared/health`; no
  health value, flag or type list in an error message.

## Security and limits

Permissions: two new reads, both used (resting in the week, history by u9/u11). The flag is not PHI
but follows D8 storage rules. Device-only (declared skip): the real resting/history permission
sheets, revocation after restart, AC 12's refused-history read, HealthKit resting samples.
`docs/architecture.md` D8 permission list is not updated by this unit (merge-protected, unowned).

Visual scope: none — no UI file changes and the fake week keeps every rendered number (RHR, sleep).
