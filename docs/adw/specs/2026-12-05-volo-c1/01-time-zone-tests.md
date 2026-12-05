---
unit: u1
intent: volo-c1
depth: D2
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'for z in UTC Asia/Tokyo Europe/Berlin America/Los_Angeles America/Santiago America/Sao_Paulo Pacific/Auckland; do out=$(CI=1 TZ=$z npx jest 2>&1) || { echo "$out" | tail -60; exit 1; }; if echo "$out" | grep -Eq "^Tests:.*skipped"; then echo "SKIPPED in $z"; exit 1; fi; echo "$z"; echo "$out" | grep -E "^(Test Suites|Tests):"; s=$(echo "$out" | sed -nE "s/^Test Suites:.* ([0-9]+) passed.*/\1/p"); t=$(echo "$out" | sed -nE "s/^Tests:.* ([0-9]+) passed.*/\1/p"); [ "${s:-0}" -ge 44 ] && [ "${t:-0}" -ge 867 ] || { echo "TOO FEW in $z"; exit 1; }; done'
base: adw/volo-v2-f1
merge: hold
---

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-c1/ (no artboard covers this unit: it changes tests only)

# u1: tests pass in any time zone; date-edge tests can fail (items 1, 3)

## Problem

- H1: the Jest suite is green only in America/Sao_Paulo. Elsewhere tests fail or silently skip.
- M2: two date-edge tests in `health-connect-source.test.ts` cannot fail in the zone the suite runs in.

## Root cause (reproduced at `origin/adw/volo-v2-f1` 66a823e, throwaway copy, 866 tests in 44 files)

| Host zone | Fail | Skip |
|---|---|---|
| America/Sao_Paulo | 0 | 0 |
| UTC, Asia/Tokyo, Europe/Berlin | 3 | 4 |
| America/Los_Angeles, America/Santiago | 2 | 4 |
| Pacific/Auckland | 3 | 3 |

The tests depend on the host zone and do not set it. `jest/time-zone-environment.js` already does that for the HealthKit tests.

| Test (under `src/`) | Dependency | Symptom |
|---|---|---|
| `shared/health/__tests__/health-connect-source.test.ts:911` | 2018-11-04 00:00 is skipped in Sao Paulo | fails in the other six zones |
| `shared/health/__tests__/healthkit-source.test.ts:573` | same | same |
| `shared/health/__tests__/zone2.test.ts:85` | 23:30 local is the next UTC day | fails in UTC, Tokyo, Berlin, Auckland |
| `shared/health/__tests__/local-date.test.ts:13`, `shared/ui/__tests__/format.test.ts:15`, `features/today/components/__tests__/today-screen.test.tsx:329` | `process.env.TZ === 'America/Sao_Paulo' ? test : test.skip` | silent skip |
| `features/activity/components/__tests__/activity-screen.test.tsx:296` | DST table keyed by host zone (Auckland, Sao Paulo) | skips in other zones |
| `health-connect-source.test.ts:308` DST week | discriminates only across a DST change such as Los Angeles, 1 Nov 2026 | cannot fail in Sao Paulo or UTC |
| `health-connect-source.test.ts:333` skipped midnight | discriminates only where 2026 skips a midnight, such as Santiago, 6 Sep | cannot fail in Sao Paulo or UTC |

Mutation check on the base: with the guard at `health-connect-source.ts:270` removed, `:333` fails on a Santiago host but passes in Sao Paulo and UTC; with millisecond arithmetic in `readDailyGroups`, `:308` fails on a Los Angeles host but passes in Sao Paulo, UTC and Santiago.

## Change

Test files only: each test sets the zone it depends on. No production file, gate file or environment file changes.

Decisions (from the proposal's warnings):

- `setTimeZone(undefined)` restores the host zone, not a file pin. A nested block inside a file-pinned file restores with `setTimeZone(FILE_ZONE)`; this includes the existing Santiago block in `healthkit-source.test.ts`.
- `healthkit-source.test.ts` builds `NOW` at module load, so its pin is a top-level call, never `beforeAll`.
- File pin (America/Sao_Paulo): `zone2`, `local-date`, `format`, `health-connect-source`, `healthkit-source`. Block pin only: `today-screen` and `activity-screen`, so their other tests keep running in the host zone.
- The Activity DST test becomes two cases, Auckland and Sao Paulo, that both always run.
- The matrix cannot prove M2. The implementer removes each guard, records the red run and restores (steps 8 and 9; step 10 does the same for the date-only test).
- Later units add tests: `verify` runs again on the integration branch before the final PR.
- u3 shares this sub-PR and edits the Today and Activity test files: apply edits by the quoted text, not by line number.

## Acceptance criteria

- AC 1: `verify` exits 0: in each of the seven zones nothing is skipped, at least 867 tests and 44 suites pass, and both summary lines print.
- AC 2: on base plus u1 alone, each zone reports 867 passed (one added: the second DST case) in 44 files.
- AC 3: `git grep -nE "test\.skip|inSaoPaulo|process\.env\.TZ" -- src` prints nothing.
- AC 4: the Activity night of 26 to 27 Sep 2026 is asserted for Auckland (`6:12`, `1:54 AM`) and Sao Paulo (`7:12`, `2:24 AM`) on any host.
- AC 5: with the skipped-midnight guard removed, "a step window never starts on a skipped midnight" fails on a UTC host.
- AC 6: with millisecond arithmetic in `readDailyGroups`, "DST week keeps seven consecutive calendar days" fails on a UTC host.
- AC 7: every nested pin restores. `git grep -oE "(beforeAll|afterAll)\(\(\) => setTimeZone\([^)]*\)" -- src` prints, per file, exactly these pairs (`beforeAll` argument → `afterAll` argument; `healthkit-mapper` is unchanged):
  - `activity-screen`: `zone` → `undefined`; `today-screen`: `'America/Sao_Paulo'` → `undefined`; `healthkit-mapper`: `zone` → `undefined`
  - `health-connect-source`: `'America/Los_Angeles'` → `FILE_ZONE`, then `'America/Santiago'` → `FILE_ZONE`; `healthkit-source`: `'America/Santiago'` → `FILE_ZONE`
  - `zone2`, `local-date`, `format`: no line
- AC 8: no assertion is weakened. The one permitted replacement of a check is `expect(new Date(startTime).getHours()).toBe(0);` by the exact-midnight assertion of step 5. `git diff -U0 -w HEAD -- src | grep -E "^-.*expect\("` (before the commit) prints three lines only: that one, and the two Activity DST lines using `expected?.[0]` and `expected?.[1]`, which step 7 rewrites to `big` and `middle` with the same values. Only the seven test files and this spec change.
- AC 9 (health data): no production file under `src/shared/health/` changes, and no library read or permission call is added. Before the commit, both print nothing: `git diff --name-only HEAD -- src/shared/health ':!src/shared/health/__tests__'` and `git diff -U0 -w HEAD -- src | grep -E "^\+.*(readRecords|aggregate[A-Za-z]*\(|requestPermission|requestAuthorization|getGrantedPermissions|query[A-Za-z]*Samples|queryStatistics)"`.
- AC 10 (date-only against timestamp): if `formatDayMonth` reads the string through `new Date('YYYY-MM-DD')` (UTC midnight), "AC 9 a date-only value does not shift a day west of UTC" fails on a UTC host with `Nov 30` for `Dec 1`, because its file pins America/Sao_Paulo, west of UTC (red run C).

Visual scope: none — only test files change.

## Implementation

"Header" means both of these: line 1 of the file is the docblock, and the declaration follows the imports (`healthkit-source.test.ts` already has both).

```ts
/** @jest-environment ./jest/time-zone-environment.js */
declare function setTimeZone(zone: string | undefined): void; // jest/time-zone-environment.js
```

"File pin" means these lines after the declaration, before any other statement. In the three files with no nested pin (`zone2`, `local-date`, `format`), write `setTimeZone('America/Sao_Paulo'); // volo-c1 u1` without the constant.

```ts
const FILE_ZONE = 'America/Sao_Paulo'; // volo-c1 u1
setTimeZone(FILE_ZONE);
```

| # | File (under `src/`) | Exact change or command |
|---|---|---|
| 1 | `shared/health/__tests__/zone2.test.ts` | Add header and file pin. |
| 2 | `shared/health/__tests__/local-date.test.ts`, `shared/ui/__tests__/format.test.ts` | Add header and file pin. Delete the `const inSaoPaulo = …` line; `inSaoPaulo(` becomes `test(`. |
| 3 | `shared/health/__tests__/healthkit-source.test.ts` | Add file pin below the existing declaration. In `describe('America/Santiago')`, `afterAll` becomes `setTimeZone(FILE_ZONE)`. |
| 4 | `shared/health/__tests__/health-connect-source.test.ts` | Add header and file pin. Inside `describe('AC 3 the week')`, wrap the "DST week" test in `describe('America/Los_Angeles')` and the "skipped midnight" test in `describe('America/Santiago')`, each with `beforeAll(() => setTimeZone(<that zone>))` and `afterAll(() => setTimeZone(FILE_ZONE))`. Test titles unchanged. |
| 5 | same file, inside the two wrapped tests | DST week: add first `expect([new Date(2026, 9, 28).getTimezoneOffset(), new Date(2026, 10, 3).getTimezoneOffset()]).toEqual([420, 480]);`. Skipped midnight: delete the "Discriminates only where" comment, add first `expect(new Date(2026, 8, 6).getHours()).toBe(1);`, and replace the `getHours()).toBe(0)` assertion on `startTime` with `expect(startTime).toBe(new Date(2026, 8, 5).toISOString());` (stronger: exact midnight). |
| 6 | `features/today/components/__tests__/today-screen.test.tsx` | Add header. Delete the `const inSaoPaulo = …` line. Put "AC 9 the earlier-day split uses device-local time", now a `test(`, inside `describe('America/Sao_Paulo')` with `beforeAll(() => setTimeZone('America/Sao_Paulo'))` and `afterAll(() => setTimeZone(undefined))`. Body unchanged. |
| 7 | `features/activity/components/__tests__/activity-screen.test.tsx` | Add header. Replace `const DST`, `const expected` and the conditional test with the block below. |
| 8 | red run A (temporary, after steps 1 to 7) | In `shared/health/health-connect-source.ts` delete the line `if (start.getHours() !== 0) start = new Date(y, m, d - days);`. Run `CI=1 TZ=UTC npx jest src/shared/health/__tests__/health-connect-source.test.ts`. Expect 2 failures: the skipped-midnight window test and "AC 11 since on a skipped midnight, clock 23:30". Record the result in the PR body, then `git checkout -- src/shared/health/health-connect-source.ts`. |
| 9 | red run B (temporary) | Same file: the `let start` line becomes `let start = new Date(new Date(y, m, d).getTime() - (days - 1) * DAY_MS);` and the range end `new Date(new Date(y, m, d).getTime() + DAY_MS)`. Same command. Expect 1 failure: "DST week keeps seven consecutive calendar days". Record, then restore with the same `git checkout`. |
| 10 | red run C (temporary) | In `shared/health/local-date.ts` the body of `formatDayMonth` becomes `const read = new Date(date);` then ``return `${MONTHS[read.getMonth()]} ${read.getDate()}`;``. Run `CI=1 TZ=UTC npx jest src/shared/health/__tests__/local-date.test.ts`. Expect 3 failures, among them the date-only test (`Nov 30`). Record, then `git checkout -- src/shared/health/local-date.ts`. |
| 11 | gates | Run `verify`, `npx tsc --noEmit`, `npx expo lint`, `npx expo export --platform android --output-dir .cache/export` (delete `.cache/export` after), the commands of AC 3, 7, 8 and 9, and `git status --short`. A zone failure not in the tables above is a new dependency: pin it the same way and name it in the PR body. |
| 12 | commit | `git add` the seven test files and this spec; `git commit -m "[adw volo-c1 u1] Make tests pass in any time zone"`. |

Step 7 block, inside `describe('AC 14 dates and instants')`:

```ts
  describe.each([
    ['Pacific/Auckland', '6:12', '1:54 AM'],
    ['America/Sao_Paulo', '7:12', '2:24 AM'],
  ])('%s', (zone, big, middle) => {
    beforeAll(() => setTimeZone(zone));
    afterAll(() => setTimeZone(undefined));

    test('AC 14 the night of 26 to 27 Sep 2026 counts real time', async () => {
      const data = await week();
      const { sleep } = view({ ...data, sleep: night(local(2026, 8, 26, 22, 48), local(2026, 8, 27, 6)) });

      expect(sleep.big).toBe(big);
      expect(sleep.axis).toEqual(['10:48 PM', middle, '6:00 AM']);
    });
  });
```

Feasibility: steps 1 to 7 and red runs A, B and C were tried on a throwaway copy of the base: `verify` exited 0 (867 tests, 44 suites in each zone), `tsc` and lint passed, the AC 7, 8 and 9 commands printed as stated, and the red runs failed as stated. `expo export` was not run.
