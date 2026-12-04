```yaml
unit: u6
intent: volo-v2
depth: D3
packaging: chain A / sub-PR 6
after: [u3, u5]
verify: bash -c 'for f in src/shared/labs/__tests__/api-client.test.ts src/shared/labs/__tests__/labs-repository.test.ts src/shared/labs/__tests__/labs-cache.test.ts src/shared/labs/__tests__/fixtures.test.ts src/shared/labs/__tests__/create-labs-repository.test.ts src/shared/labs/__tests__/root-layout.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/shared/labs && npx tsc --noEmit && ! grep -rlE "expo-(sqlite|secure-store)" src | grep -v "^src/shared/labs/" && ! grep -rn "console\." src/shared/labs'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ — numbers and texts come from the
  scripts in Today, ScoreMap (both modes), Area (all 8 areas), BioAge, Labs (4 draws), Move (plan),
  StateScores (kind=offline). The `.dc.html` scripts are truth. The PNGs only show the first viewport.

Answers that touch u6:
- **Q1**: no effect. Labs data does not include activity. The plan targets (150 min of Zone 2, 2 strength
  sessions, 1 interval session, 8,000 steps, 480 min of sleep) come from this API. The amounts already
  done come from u4.
- **Q3**: no effect. "Reschedule", "Upload results" and "Full report" call no endpoint.
- Decided: name, initials, peer group, plan targets and area texts come from the fake API. This unit owns them.

Plan: docs/adw/plans/2026-12-03-volo-v2-06-labs-api.md. u6 is the labs contract hub for u8 to u12.
They read it through `useLabsRepository` and `LABS_QUERY_KEY`. When this spec differs from their guesses, this spec wins.

## Handoff decisions

- Q7 — The 12 units build strictly one after another (`after` edges) (decided).

## Problem

Screens u7 to u12 show blood-test numbers and model texts. No code supplies them yet. The brief asks
for a real typed client behind a fake transport. Pointing the client at a real backend must take only a
base-URL change. The design also has an Offline state ("Offline · showing what was saved at 07:40").
That state needs a last-good copy on the device. The copy holds health data, so review.md §15 makes an
unencrypted store a Blocking finding. architecture.md D8 lists SQLCipher as "to verify".

## Design

**Chosen: one report endpoint, a typed client over an injected transport, and an encrypted SQLite cache.**
- `GET {baseUrl}/v1/report` returns one `LabsReport`. When `EXPO_PUBLIC_LABS_API_URL` is set, the client
  uses a `fetch` transport. When it is not set, it uses the fake transport. The fake transport waits
  800 ms, returns `JSON.stringify(FIXTURE)`, and fails when the device is offline. Either way the
  response goes through the same parse and validation path.
- The fake path reads u1's `getActiveScenario()` on every call, so the visual renders can force
  offline, pending and seeded states.
- Cache: `expo-sqlite` built with **SQLCipher**. u1 sets `useSQLCipher: true`. The key is 32 random
  bytes from `expo-crypto`, kept in `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`.
  `PRAGMA key` runs first. Then `PRAGMA cipher_version` must return a row. If it does not, the binary
  has no SQLCipher; the docs say `PRAGMA key` then "has no effect and does not throw". In that case the
  cache **fails closed** and keeps data in memory only. So the app never writes plaintext.

Rejected:
- SecureStore holding the whole report: the payload is about 12 KB. Some older iOS versions refuse
  values over about 2 KB.
- AsyncStorage or plain SQLite: Blocking (rule #3, review.md §15).
- A TanStack Query persister on MMKV: a new dependency, and its key still needs SecureStore.
- One endpoint per screen: the offline snapshot would no longer be atomic.
- A JSON fixture file: a TS object with `satisfies LabsReport` fails `tsc` when the shape drifts.

## Change

New files in `src/shared/labs/`:
- `types.ts`, `api-client.ts`, `fake-transport.ts`, `fixtures.ts`, `labs-cache.ts`, `labs-repository.ts`.
- `create-labs-repository.ts`: the only file that imports `expo-sqlite`, `expo-secure-store`,
  `expo-crypto` and `expo-network`.
- `labs-context.tsx`: `LabsRepositoryProvider`, `useLabsRepository` and `LABS_QUERY_KEY`.

Edits:
- `src/app/_layout.tsx`: wrap the tree in the provider.
- `src/shared/visual/scenario.ts`: one additive key, `ScenarioFlags.labs`.

**Contract** (the full field list is in plan Task 1):
```ts
export const LABS_QUERY_KEY = ['labs', 'report'] as const;
interface LabsRepository { getReport(): Promise<LabsSnapshot> }
type LabsSnapshot =
  | { source: 'network'; report: LabsReport; savedAt: string }
  | { source: 'cache'; report: LabsReport; savedAt: string; reason: 'offline' | 'server' };
class LabsError extends Error { reason: 'offline' | 'server' | 'invalid' }
// u1 ScenarioFlags gains: labs?: 'live' | 'pending' | 'seeded'
```
`savedAt` is an ISO instant (`toISOString`). In `LabsReport`, `plan.sleepGoalMinutes` is 480 and ALT's
`optimalLow` is 7.

**Precondition from u1.** u1's spec lists `expo-sqlite` (with `useSQLCipher`) and `expo-network`. u1
must also install `expo-secure-store` and `expo-crypto`. If any of these is missing on the integration
branch, the implementer stops with `blocked: u1 missing <dep>`. It never edits package.json or app.json.

## Acceptance criteria

- **AC 1**: `LabsApiClient(baseUrl, transport).getReport()` makes exactly one `GET ${baseUrl}/v1/report`
  per call. Neither the client nor the repository retries internally. The response maps as follows:
  - Non-2xx: `LabsError('server')`.
  - Bad JSON, or any `LabsReport` field missing or of the wrong type: `LabsError('invalid')`. Every
    nested field is checked (plan Task 3).
  - The error message never contains the body.
- **AC 2**: Date formats are enforced by the parser:
  - `tests[].drawnOn` must be a real `YYYY-MM-DD`. `2026-02-30` and `2026-11-18T00:00:00Z` are rejected.
  - `nextDraw.at` must be `YYYY-MM-DDTHH:mm` with no offset. `…T08:00Z` and `…T08:00+01:00` are rejected.
  - A cache row whose `saved_at` is not an ISO instant (`/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/`)
    is a miss.
- **AC 3**: `fetchTransport` aborts after 15,000 ms with an `AbortController` and maps that to
  `LabsError('offline')`. A network `TypeError` also maps to `offline`. Both are tested with fake timers
  and a mocked `fetch`.
- **AC 4**: The fake transport resolves after `latencyMs` (default 800). It returns 404 for any path
  other than `/v1/report`. On each call it reads `getActiveScenario()`:
  - `flags.network === 'offline'`: `LabsError('offline')`.
  - `flags.labs === 'pending'`: a promise that never settles.
  - Otherwise: it asks `isOnline()` (expo-network). `false` gives `offline`.
- **AC 5**: With `flags.labs === 'seeded'`, `createLabsRepository`'s cache read returns `FIXTURE` with
  `savedAt = new Date(2026, 11, 3, 7, 40).toISOString()`, which is local 07:40 on 3 Dec. It writes
  nothing to the SQLite file. So `{network: 'offline', labs: 'seeded'}` gives
  `source: 'cache', reason: 'offline'`.
- **AC 6**: Repository results:
  - Client succeeds: write `{baseUrl, report, savedAt: now()}` and return `source: 'network'`.
  - Client fails with `offline` or `server`, and the cache has an entry for the **same base URL**:
    return the entry with `source: 'cache'` and `reason` set to that error's reason.
  - `invalid`: always rethrown, and it never overwrites the cache. A body without `summary` leaves the
    old entry in place.
  - Any cache open, read or write failure counts as a miss (reads) or is ignored (writes). The
    original `LabsError` is rethrown, never the cache error.
- **AC 7**: The cache runs `PRAGMA key = "x'<64 hex>'"` before any other statement. The key is created
  once and reused. If `cipher_version` returns no row, no `CREATE`, `INSERT` or `SELECT` touches the
  file, and the cache works in memory. If the key cannot read the database file, the file is deleted
  and recreated once. A row stores `base_url`. `read(baseUrl)` ignores rows saved with another base URL.
- **AC 8**: `fixtures.test.ts` deep-equals `FIXTURE` against literal expected tables written into the
  test from plan Task 2. This covers every marker's bounds and scale, all area rows, the tests, the plan
  and every text. It also checks the derived facts: 8 markers out of range at Nov and 7 at Aug, and the
  Aug scores in radar order are `[205,208,214,242,241,204,186,192]`. `scoresNote` names **Liver**
  (largest `potential − score`, 75), and `ageNote` names Liver at +4.8. Both agree with the data, as u9
  renders them.
- **AC 9**: `create-labs-repository.test.ts` mocks the four native modules. It checks three things.
  The default path is the fake transport, unless `EXPO_PUBLIC_LABS_API_URL` is set. Each scenario flag
  in AC 4 and AC 5 behaves as described, read at call time. With `cipher_version` mocked empty, nothing
  is written to SQLite.
- **AC 10**: `root-layout.test.tsx` renders `src/app/_layout.tsx` with `Stack` mocked to a probe. The
  probe calling `useLabsRepository()` gets a repository. `useLabsRepository()` outside the provider
  throws `useLabsRepository needs a LabsRepositoryProvider`.
- **AC 11**: No `console.*` in `src/shared/labs`. No `expo-sqlite` or `expo-secure-store` import outside
  `src/shared/labs`. Both checks are in `verify`.

## Trap domains

- **Health data**: lab values are PHI-like. They live in memory (TanStack Query, with no persister) and
  in the encrypted cache only. Errors carry only `reason`.
- **Storage**: SQLCipher plus a SecureStore key, failing closed (AC 7). `allowBackup: false` is already
  set. SecureStore entries are excluded from Auto Backup, so a database restored without its key goes
  through the reset path.
- **Logging**: none (AC 11).
- **Date/TZ**: covered by AC 2 and AC 5. `drawnOn` is date-only and is parsed with u3's
  `parseLocalDate`, never with `new Date('YYYY-MM-DD')`. `nextDraw.at` is a local wall time: screens
  split it into parts, never pass it to `new Date`. `savedAt` is an instant, shown as local `HH:mm`.
- **Sync/retry**: reads only, so no idempotency key is needed. AC 1 means one request per call. When
  offline, the repository returns the cache, so query retries do not spin. Consumers set `retry: false`.
- **Permissions config**: none here. `expo-network` adds `ACCESS_NETWORK_STATE` through u1.

## Notes for screen units

- `areas` comes in radar order: Longevity, Heart, Lung, Brain, Inflammation, Metabolic, Kidney, Liver.
  `scores[i]` and `values[i]` align with `tests[i]`, oldest first.
- Each area carries its own `status`; screens never derive thresholds.
- In range means `(optimalLow ?? −∞) ≤ v ≤ optimalHigh`. A null `optimalLow` is the design's `<hi` form.
- The peer percentile uses `peerGroup.mean` 200 and `sd` 22.
- "55 min of Zone 2 left" is `plan.items[zone2].goal` minus the Zone 2 minutes done this week (u4). The
  rest of that line is `summary.coaching.reason`.
- The next-draw weekday is derived from the date, so it shows TUE 12 JAN. Labs.dc.html prints MON; the
  date is the truth.

Visual scope: none. This is a data layer, and the only route change is a provider with no pixels.
