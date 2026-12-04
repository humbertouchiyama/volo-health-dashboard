# u6 Labs API: implementation plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** Add a typed Labs API client with a fake transport, a fixture that holds every number and text
the design shows, a repository, and an encrypted last-good cache.
**Architecture:** `src/shared/labs/` is a data layer used by the Today, Scores, VOLO Age, Labs and
Activity features. `create-labs-repository.ts` is the only place that imports native modules, so the
tests inject plain fakes. The SQLCipher cache fails closed.
**Tech Stack:** Expo SDK 58. The libraries are `expo-sqlite` (with `useSQLCipher`), `expo-secure-store`,
`expo-crypto` and `expo-network`. Tests use Jest (jest-expo) with fake timers.
**Spec:** docs/adw/specs/2026-12-03-volo-v2/06-labs-api.md

Rules: write no `console.*` and no `any`. A comment is one terse line with a spec reference. Run TDD
per task with superpowers:test-driven-development: write the test, see it fail, implement, see it pass.

## Task 0: Precondition check (run before any edit)

```bash
for p in expo-sqlite expo-network expo-secure-store expo-crypto; do grep -q "\"$p\"" package.json || { echo "blocked: u1 missing $p"; exit 1; }; done
grep -q useSQLCipher app.json || { echo "blocked: u1 missing useSQLCipher"; exit 1; }
[ -f src/shared/health/local-date.ts ] || { echo "blocked: u3 not merged"; exit 1; }
grep -q getActiveScenario src/shared/visual/scenario.ts || { echo "blocked: u1 scenario missing"; exit 1; }
```
If any check fails, stop and report `blocked`. Do not edit package.json or app.json.

## Task 1: `types.ts`

```ts
export type AreaId = 'longevity' | 'heart' | 'lung' | 'brain' | 'inflammation' | 'metabolic' | 'kidney' | 'liver';
export type ScoreStatus = 'excellent' | 'good' | 'average' | 'marginal' | 'poor';
export type LocalDate = string;      // YYYY-MM-DD, spec Trap domains
export type LocalDateTime = string;  // YYYY-MM-DDTHH:mm wall time, no offset
export interface LabTest { id: string; drawnOn: LocalDate; bioAge: number; calendarAge: number }
export interface Driver { marker: string; value: number; unit: string; points: number }
export interface Area { id: AreaId; name: string; shortName: string; scores: number[]; status: ScoreStatus;
  potential: number; bioAge: number; drivers: Driver[]; actions: [string, string] }
export interface Marker { id: string; name: string; unit: string; optimalLow: number | null; optimalHigh: number;
  scaleLow: number; scaleHigh: number; values: number[]; areas: { area: AreaId; strength: number }[] }
export interface PlanItem { id: 'zone2' | 'strength' | 'intervals'; name: string; areas: AreaId[]; goal: number; unit: 'min' | 'sessions' }
export interface LabsReport {
  version: 1;
  profile: { firstName: string; initials: string; chronologicalAge: number };
  peerGroup: { label: string; ageFrom: number; ageTo: number; mean: number; sd: number };
  model: { name: string; version: string; reference: string };
  tests: LabTest[];                  // oldest first; scores[i] and values[i] align with tests[i]
  nextDraw: { at: LocalDateTime; note: string };
  panel: { name: string; markerCount: number };
  pace: { sinceTestId: string; calendarYears: number; biologicalYears: number };
  areas: Area[];                     // radar order
  markers: Marker[];                 // the key markers, as listed in Labs
  summary: { focusArea: AreaId; headline: string; moved: { area: AreaId; why: string }[];
    coaching: { area: AreaId; planItem: PlanItem['id']; reason: string };
    scoresNote: string; ageNote: string; biggestLever: string };
  plan: { stepGoal: number; sleepGoalMinutes: number; restingHrReference: number; items: PlanItem[];
    metricLinks: { steps: AreaId[]; heart: AreaId[]; sleep: AreaId[] } };
}
export type LabsErrorReason = 'offline' | 'server' | 'invalid';
export class LabsError extends Error { constructor(readonly reason: LabsErrorReason) { super(`Labs request failed: ${reason}`); this.name = 'LabsError'; } }
export type LabsSnapshot =
  | { source: 'network'; report: LabsReport; savedAt: string }
  | { source: 'cache'; report: LabsReport; savedAt: string; reason: 'offline' | 'server' };
```

## Task 2: `fixtures.ts` with test `__tests__/fixtures.test.ts`

Write `export const FIXTURE = { … } satisfies LabsReport;`. The values are below. Copy the texts
character for character. They use typographic characters: `–` `−` `’` `µ` `₂`.

**Scalars**
- `profile`: firstName `Luke`, initials `LM`, chronologicalAge `37`.
- `peerGroup`: label `Men 35–39`, ageFrom 35, ageTo 39, mean 200, sd 22.
- `model`: `JUPITER`, `1.2`, `UK Biobank`.
- `panel`: `Comprehensive panel`, 42.
- `nextDraw.at`: `2027-01-12T08:00`.
- `nextDraw.note`: `Fast 10 hours before. Avoid hard training for 48 hours so hs-CRP and ALT reflect your baseline.`
- `pace`: sinceTestId `2026-02`, calendarYears 0.8, biologicalYears −1.3.

**`tests`**

| id | drawnOn | bioAge | calendarAge |
|---|---|---|---|
| 2026-02 | 2026-02-11 | 35.9 | 36.3 |
| 2026-05 | 2026-05-13 | 35.4 | 36.5 |
| 2026-08 | 2026-08-12 | 35.2 | 36.8 |
| 2026-11 | 2026-11-18 | 34.6 | 37.0 |

The May and Aug bio ages are read off the BioAge polyline (y 59 and y 64). Calendar ages are linear.

**`summary`**
- focusArea: `liver`.
- headline: `Liver slipped to 181. Zone 2 is your lever this month.`
- moved: liver `ALT and triglycerides up`; kidney `eGFR improving, 3rd test in a row`.
- coaching: area liver, planItem zone2, reason `It's the habit most tied to lowering ALT before your 12 Jan draw.`
- scoresNote: `Each line runs from your score to your potential, the score that area would reach if every out-of-range biomarker were optimal. A long line means a lot is left to gain; Liver has the most.`
  (The design says Metabolic, but the data gives Liver 75 > Metabolic 70; spec AC 8.)
- ageNote: `VOLO™ Age is how old each system looks from your blood, measured against people of known age. Liver reads 4.8 years older than you, which is where the most is to gain.`
- biggestLever: `Liver reads 41.8, the only area over 3 years older than you. Bringing ALT into range is the change most likely to lower your VOLO™ Age on 12 Jan.`

**`plan`**
- stepGoal 8000, sleepGoalMinutes 480 (Today's sleep bar: 7:12 = 90%), restingHrReference 60.
- metricLinks: steps `[]`, heart `[heart, lung]`, sleep `[brain]`.
- items:
  - zone2 `Zone 2 cardio`, areas [liver, metabolic], goal 150, unit min.
  - strength `Strength`, areas [longevity, metabolic], goal 2, unit sessions.
  - intervals `Intervals`, areas [heart, lung], goal 1, unit sessions.

**`areas`** (in radar order; scores are Feb, May, Aug, Nov; drivers are marker / value / unit / points)

| id | name / short | scores | status | pot | bioAge | drivers |
|---|---|---|---|---|---|---|
| longevity | Longevity / LONGEVITY | 204 206 205 205 | average | 241 | 36.1 | RDW 13.1 % +4 · HbA1c 5.3 % +3 · Albumin 4.6 g/dL +1 · ALT 52 U/L −3 |
| heart | Heart / HEART | 212 210 208 205 | average | 241 | 36.4 | HDL-C 54 mg/dL +9 · hs-CRP 0.8 mg/L +6 · ApoB 98 mg/dL −6 · LDL-C 121 mg/dL −4 |
| lung | Lung / LUNG | 205 209 214 217 | good | 246 | 33.2 | Hemoglobin 15.1 g/dL +8 · hs-CRP 0.8 mg/L +6 · RDW 13.1 % +3 |
| brain | Brain / BRAIN | 236 240 242 245 | excellent | 262 | 29.5 | Homocysteine 8.2 µmol/L +18 · Vitamin B12 612 pg/mL +14 · hs-CRP 0.8 mg/L +7 · Omega-3 index 7.8 % +6 |
| inflammation | Inflammation / INFLAM. | 230 236 241 245 | excellent | 250 | 30.1 | hs-CRP 0.8 mg/L +24 · White cells 5.4 K/µL +12 · Ferritin 110 ng/mL +6 · Albumin 4.6 g/dL +3 |
| metabolic | Metabolic / METABOLIC | 203 205 204 204 | average | 274 | 36.8 | HbA1c 5.3 % +5 · Fasting glucose 94 mg/dL +3 · HDL-C 54 mg/dL +2 · Triglycerides 168 mg/dL −6 |
| kidney | Kidney / KIDNEY | 182 184 186 190 | marginal | 239 | 39.0 | eGFR 88 mL/min −6 · Creatinine 1.12 mg/dL −3 · Cystatin C 0.94 mg/L −2 · BUN 14 mg/dL +1 |
| liver | Liver / LIVER | 204 198 192 181 | poor | 256 | 41.8 | ALT 52 U/L −11 · Triglycerides 168 mg/dL −7 · GGT 41 U/L −3 · Albumin 4.6 g/dL +2 |

**`actions`** (two per area, verbatim):
- longevity: 1. `Two strength sessions a week. Muscle mass is among the strongest predictors of longevity.` 2. `Bringing ALT into range would also lift this score by about 3 points.`
- heart: 1. `One interval session a week raises VO₂ max, the activity measure most tied to heart score.` 2. `ApoB is your largest drag. Worth discussing with your doctor at your next visit.`
- lung: 1. `Up 12 points since February, in step with your rising cardio minutes.` 2. `Add one interval session to keep the trend going.`
- brain: 1. `Keep a steady sleep schedule; consistency is the habit most linked to this score.` 2. `Omega-3 index is just under 8 %, the last point of headroom.`
- inflammation: 1. `Near your potential. Keep a recovery day after hard sessions.` 2. `Avoid testing within 48 hours of a hard workout; it can raise hs-CRP.`
- metabolic: 1. `Walk 10 minutes after your largest meal. It blunts glucose spikes, your biggest gap to potential.` 2. `Two strength sessions a week build muscle that clears glucose.`
- kidney: 1. `Keep your daily walks. Steady low-intensity movement tracks with your eGFR gains over three tests.` 2. `Hydrate before your draw: dehydration can lower eGFR on the day.`
- liver: 1. `Zone 2 cardio, 150 min a week. The habit most linked to lowering ALT in people with your profile. You are at 95 this week.` 2. `Fewer than 4 drinks a week. Alcohol is the second-largest lever on GGT and triglycerides.`

**`markers`** (in Labs order; `optimalLow` null is the design's `0`, shown as `<hi`; values are Feb, May, Aug, Nov)

| id | name | unit | optLo | optHi | scale | values | areas (strength) |
|---|---|---|---|---|---|---|---|
| alt | ALT | U/L | 7 | 35 | 0–80 | 31 36 44 52 | liver 9, metabolic 5 |
| ggt | GGT | U/L | 8 | 40 | 0–80 | 30 33 37 41 | liver 8, longevity 4 |
| tg | Triglycerides | mg/dL | null | 100 | 0–250 | 118 131 149 168 | liver 7, metabolic 8 |
| apob | ApoB | mg/dL | null | 80 | 40–160 | 91 93 95 98 | heart 9 |
| ldl | LDL-C | mg/dL | null | 100 | 40–200 | 114 116 119 121 | heart 8 |
| egfr | eGFR | mL/min | 90 | 130 | 40–140 | 84 85 86 88 | kidney 10 |
| creatinine | Creatinine | mg/dL | 0.7 | 1.1 | 0.4–1.6 | 1.18 1.16 1.14 1.12 | kidney 9 |
| omega3 | Omega-3 index | % | 8 | 12 | 2–12 | 6.9 7.2 7.5 7.8 | brain 6, heart 4 |
| hscrp | hs-CRP | mg/L | null | 1 | 0–5 | 1.6 1.2 1.0 0.8 | inflammation 10, heart 6 |
| hba1c | HbA1c | % | 4 | 5.6 | 4–7 | 5.4 5.3 5.3 5.3 | metabolic 9, longevity 8 |
| glucose | Fasting glucose | mg/dL | 70 | 99 | 60–130 | 96 93 95 94 | metabolic 9 |
| homocysteine | Homocysteine | µmol/L | null | 10 | 4–20 | 9.1 8.8 8.4 8.2 | brain 8 |

Test (`fixtures.test.ts`, spec AC 8). Write the tables above into the test as **literal** expected
objects. Do not import them from `fixtures.ts`. Then:
- `expect(FIXTURE).toEqual(EXPECTED)`. This covers every marker's `optimalLow`, `optimalHigh`,
  `scaleLow`, `scaleHigh`, values and areas; every area row; the tests, plan, profile and every text.
- `parseLabsReport(JSON.stringify(FIXTURE))` deep-equals `FIXTURE`.
- Derived facts:
  - Out-of-range counts are 8 at index 3 and 7 at index 2.
  - The Aug scores in radar order are `[205,208,214,242,241,204,186,192]`.
  - The area with the largest `potential − scores[3]` is `liver`, and `scoresNote` contains `Liver has the most`.
  - The area with the largest `bioAge` is `liver`, and `ageNote` contains `4.8 years older`.

## Task 3: `api-client.ts` with test `__tests__/api-client.test.ts` (part 1)

```ts
export interface TransportRequest { method: 'GET'; url: string }
export interface TransportResponse { status: number; body: string }
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;
export class LabsApiClient { constructor(readonly baseUrl: string, private transport: Transport) {}
  getReport(): Promise<LabsReport> }   // one GET `${baseUrl.replace(/\/$/, '')}/v1/report`, no retry (AC 1)
export const FETCH_TIMEOUT_MS = 15_000;
export const fetchTransport: Transport;   // AbortController timeout or TypeError -> LabsError('offline') (AC 3)
export function parseLabsReport(body: string): LabsReport;  // throws LabsError('invalid')
```
- `getReport`: a status outside 200–299 throws `LabsError('server')`. A `LabsError` from the transport
  passes through unchanged. Any other throw becomes `LabsError('offline')`.
- `parseLabsReport` is a hand-written guard over **every** field in Task 1. Use small helpers
  (`str`, `num` (finite), `arr`, `oneOf`, `obj`) that throw `LabsError('invalid')`. The rules:
  - `version === 1`. Every object field is present and of its type, and enums are in their sets.
  - `areas` is 8 long with unique ids. `actions` is 2 long. `optimalLow` is a number or null.
  - Every `scores` and `values` array has length `tests.length`.
  - `summary.focusArea`, `moved[].area` and `coaching.area` are `AreaId`s, and `coaching.planItem`
    is an item id.
  - `drawnOn` matches `/^\d{4}-\d{2}-\d{2}$/` and gets through `parseLocalDate` from
    `@/shared/health/local-date`.
  - `nextDraw.at` matches `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/`, and its date part passes `parseLocalDate`.
  - Messages carry no body text.

Tests:
- A trailing slash is normalised.
- One call makes exactly one transport call, even on 500. Check with a `jest.fn` transport.
- 500 gives `server`.
- `not json` and `{version:2}` give `invalid`. So does FIXTURE with `summary` deleted, and FIXTURE
  with `plan.sleepGoalMinutes: '480'`.
- drawnOn `2026-02-30` or `2026-11-18T00:00:00Z` gives `invalid`. nextDraw.at `2027-01-12T08:00Z` or
  `2027-01-12T08:00+01:00` gives `invalid`.
- `error.message` never includes the body.
- `fetchTransport` (fake timers, mocked `global.fetch`):
  - A reject with a TypeError gives `offline`.
  - A fetch that never settles and rejects on abort gives `offline` once 15,000 ms have passed, and
    not before.

## Task 4: `fake-transport.ts` with test `__tests__/api-client.test.ts` (part 2)

```ts
export const FAKE_BASE_URL = 'https://labs.fake.volo';
export function createFakeTransport(opts: { isOnline: () => Promise<boolean>; latencyMs?: number;
  scenario?: () => Scenario | null }): Transport;   // scenario defaults to u1 getActiveScenario
```
Per call (spec AC 4):
- Read `scenario()?.flags`. If `labs === 'pending'`, return `new Promise(() => {})`.
- Wait `latencyMs` (default 800) with `setTimeout`.
- If `network === 'offline'`, or `await isOnline()` is false, throw `LabsError('offline')`.
- On `/v1/report` return `{status: 200, body: JSON.stringify(FIXTURE)}`. On any other path return 404.

Edit `src/shared/visual/scenario.ts` additively: `ScenarioFlags` gains `labs?: 'live' | 'pending' | 'seeded'`.
Change nothing else in that file.

Tests (fake timers): the request does not resolve at 799 ms and resolves at 800 ms. An offline device
gives `offline`. The offline flag gives `offline` without calling `isOnline`. Pending does not settle
after 60 s. `/v2/x` gives `server`. Client plus fake transport returns FIXTURE.

## Task 5: `labs-cache.ts` with test `__tests__/labs-cache.test.ts`

```ts
export interface CacheDb { execAsync(sql: string): Promise<void>; getFirstAsync<T>(sql: string, ...p: string[]): Promise<T | null>;
  runAsync(sql: string, ...p: string[]): Promise<unknown>; closeAsync(): Promise<void> }
export interface LabsCacheDeps { openDb(): Promise<CacheDb>; deleteDb(): Promise<void>;
  getKey(): Promise<string | null>; setKey(hex: string): Promise<void>; randomHex(bytes: number): string }
export interface CacheEntry { baseUrl: string; report: LabsReport; savedAt: string }
export interface LabsCache { read(baseUrl: string): Promise<CacheEntry | null>; write(e: CacheEntry): Promise<void>; clear(): Promise<void> }
export function createLabsCache(deps: LabsCacheDeps): LabsCache;
export function createMemoryLabsCache(): LabsCache;
export const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
```
- The cache opens lazily, once, through a memoised promise. Steps:
  1. Get the key with `getKey()`. If it is null, call `randomHex(32)` and `setKey`.
  2. Check the key against `/^[0-9a-f]{64}$/`, then `execAsync(\`PRAGMA key = "x'${hex}'"\`)`.
  3. Run `getFirstAsync('PRAGMA cipher_version')`. If it returns null, close the database and use
     `createMemoryLabsCache()` for the session (fail closed, AC 7).
  4. Run `execAsync('SELECT count(*) FROM sqlite_master')`. If it throws, the file is unreadable with
     this key. Close it, `deleteDb()`, and repeat from step 2 once.
  5. Run `CREATE TABLE IF NOT EXISTS labs_cache (id INTEGER PRIMARY KEY CHECK (id = 1), base_url TEXT NOT NULL, body TEXT NOT NULL, saved_at TEXT NOT NULL)`.
  If anything in steps 1 to 5 still throws, use the memory cache for the session.
- `write` runs `INSERT OR REPLACE INTO labs_cache (id, base_url, body, saved_at) VALUES (1, ?, ?, ?)`.
- `read(baseUrl)` returns null in each of these cases:
  - no row;
  - `base_url !== baseUrl`;
  - `saved_at` fails `ISO_INSTANT`, or `Date.parse` of it is not finite;
  - `parseLabsReport(body)` throws.
  When the body fails to parse, `read` also deletes the row.
- The memory cache applies the same base-URL and savedAt rules.

Tests use a fake `CacheDb` that records SQL. They must check:
- `PRAGMA key` comes first.
- The key is created once and reused.
- `cipher_version` null: no `CREATE`, `INSERT` or `SELECT … labs_cache` is recorded, and
  write-then-read still round-trips.
- When the probe throws, `deleteDb` is called once and the cache recovers.
- A row from another base URL reads as null.
- `saved_at` `03/12/2026 07:40` or `2026-12-03T07:40` reads as null.
- A corrupt body reads as null.
- `openDb` rejecting gives a working memory cache.

## Task 6: `labs-repository.ts` with test `__tests__/labs-repository.test.ts`

```ts
export interface LabsRepository { getReport(): Promise<LabsSnapshot> }
export function createRepository(deps: { client: LabsApiClient; cache: LabsCache; now: () => Date }): LabsRepository;
```
`getReport` calls `client.getReport()` once:
- **On success:** set `savedAt = now().toISOString()`. Write `{baseUrl: client.baseUrl, report, savedAt}`
  inside a `try`, ignoring failure. Return `{source: 'network', report, savedAt}`.
- **On catch:** turn a non-`LabsError` into `LabsError('offline')`. If the reason is `invalid`, rethrow
  it. Otherwise `hit = await cache.read(client.baseUrl).catch(() => null)`. If there is a hit, return
  `{source: 'cache', report, savedAt, reason}`. Otherwise rethrow the **original** error.

Tests use a fake transport (latency 0, `scenario: () => null`), the memory cache, and the clock
`2026-12-03T07:40:00Z`. They must check:
- Online gives `network`, and the cache is written.
- Offline afterwards gives `cache`, `reason: 'offline'`, with the same savedAt.
- 500 with a cache gives `reason: 'server'`.
- Offline with an empty cache rejects `offline`.
- A body without `summary` rejects `invalid`, and the cache still holds the earlier entry.
- A cache whose `read` throws, while offline, rejects with the original `offline` error.
- A cache whose `write` throws still returns `network`.
- An entry written under base URL A is not served to a client with base URL B.
- Each `getReport` makes one transport call.

## Task 7: `create-labs-repository.ts`, `labs-context.tsx`, `_layout.tsx`

```ts
export function createLabsRepository(opts: { latencyMs?: number; isOnline?: () => Promise<boolean>;
  baseUrl?: string } = {}): LabsRepository
```
- `baseUrl` defaults to `process.env.EXPO_PUBLIC_LABS_API_URL`.
  - When non-empty: `new LabsApiClient(baseUrl, fetchTransport)` with the SQLite cache. Scenarios are
    ignored.
  - Otherwise: `new LabsApiClient(FAKE_BASE_URL, createFakeTransport({ isOnline, latencyMs }))`. The
    cache is the SQLite cache wrapped by `seededCache(inner)`. When
    `getActiveScenario()?.flags.labs === 'seeded'` at call time, its `read` returns
    `{baseUrl: FAKE_BASE_URL, report: FIXTURE, savedAt: new Date(2026, 11, 3, 7, 40).toISOString()}`
    and its `write` is a no-op. Otherwise it delegates to `inner`.
- Default `isOnline`: `const s = await Network.getNetworkStateAsync(); return s.isConnected !== false && s.isInternetReachable !== false;`.
- Cache deps:
  - `SQLite.openDatabaseAsync('labs-cache.db')` and `SQLite.deleteDatabaseAsync('labs-cache.db')`.
  - `SecureStore.getItemAsync` and `setItemAsync` with key `labs-cache-key` and
    `{ keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }`.
  - `Crypto.getRandomBytes(n)` turned into hex.
  - `now: () => new Date()`.
- Check each named API in the v58 docs before use.

`labs-context.tsx`: `LabsRepositoryProvider`, `useLabsRepository` (it throws
`useLabsRepository needs a LabsRepositoryProvider`) and `export const LABS_QUERY_KEY = ['labs', 'report'] as const;`.

`src/app/_layout.tsx`: add `const labsRepository = createLabsRepository();` at module scope. Wrap the
existing children of `QueryClientProvider` in `<LabsRepositoryProvider repository={labsRepository}>`.
Change nothing else.

Tests:
- `__tests__/create-labs-repository.test.ts` uses `jest.mock` for `expo-sqlite`, `expo-secure-store`,
  `expo-crypto` and `expo-network`, with an SQL-recording db. It uses `setActiveScenario` from u1. It
  must check:
  - With no env, the GET goes to `FAKE_BASE_URL`.
  - With `baseUrl: 'https://api.example.test'`, the mocked `global.fetch` gets
    `https://api.example.test/v1/report`.
  - Scenario `{network: 'offline', labs: 'seeded'}` set **after** construction gives `cache`, `offline`,
    and a savedAt whose local `getHours()` is 7 and `getMinutes()` is 40.
  - `labs: 'pending'` does not settle.
  - With `cipher_version` mocked to null, no `INSERT` is recorded after a successful read.
  - Reset the scenario in `afterEach`.
- `__tests__/root-layout.test.tsx` mocks `create-labs-repository` to return a stub, and mocks
  `expo-router`'s `Stack` as a probe that renders `useLabsRepository() === stub ? 'ok' : 'no'`. Mock
  `Stack.Screen` as null, and add any other mocks u2's layout needs (fonts, splash). It renders the
  default export of `@/app/_layout`, then expects `ok`. It also expects `useLabsRepository` outside a
  provider to throw.

## Task 8: Gates and self-check

```bash
set -e   # `! cmd` is exempt from set -e, so each negated check ends in `|| exit 1`
bash -c 'for f in src/shared/labs/__tests__/api-client.test.ts src/shared/labs/__tests__/labs-repository.test.ts src/shared/labs/__tests__/labs-cache.test.ts src/shared/labs/__tests__/fixtures.test.ts src/shared/labs/__tests__/create-labs-repository.test.ts src/shared/labs/__tests__/root-layout.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/shared/labs && npx tsc --noEmit && ! grep -rlE "expo-(sqlite|secure-store)" src | grep -v "^src/shared/labs/" && ! grep -rn "console\." src/shared/labs'
npx expo lint
CI=1 npx jest
npx expo export --platform android --output-dir "$WT/.cache/export" && rm -rf "$WT/.cache/export"
! grep -rln "AsyncStorage" src/shared/labs || exit 1
! grep -rlE "expo-(sqlite|secure-store|network|crypto)" src/shared/labs --include='*.ts' --include='*.tsx' --exclude-dir=__tests__ | grep -v '^src/shared/labs/create-labs-repository.ts$' || exit 1
TZ=America/Sao_Paulo CI=1 npx jest src/shared/labs
```
Device check (a declared skip, owner's call). On a dev build, `PRAGMA cipher_version` should return a
row. Pull `labs-cache.db` with `adb`; it should not open in plain `sqlite3`.

Commit per task, using message prefix `u6:`.
