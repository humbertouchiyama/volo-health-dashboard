```yaml
unit: u9
intent: volo-v2-f1
depth: D2
packaging: chain A / sub-PR 9
after: [u8]
verify: bash -c 'f=src/features/connect/components/__tests__/done-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; TZ=America/Sao_Paulo CI=1 npx jest src/features/connect src/shared/visual && npx tsc --noEmit'
merge: hold
```

designs (under /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/):
- `png/ConnectDone.png`, `png/ConnectIOSDone.png`, `png/ConnectIOSImport.png` (row counts); the `isDone` block and `renderVals` of `Connect.dc.html`; CHANGES.md B2

# u9: Connect Done screen with "Allow past data"

## Owner answers

- **Q2** (decided): iOS "Don't allow" cannot be detected; a real refusal normally completes as granted. So iOS can reach Done with nothing shared: its tiles read `No data` and nothing claims otherwise.
- **Q5** (decided): the "Zone 2 minutes rose 40% since August" line appears only with the fake health source; real devices show the neutral "first insight arrives after a week of data".
- **Q6** (decided): Done and import counts count back to the first blood test (February) on iOS, and on Android once past data is allowed. For Done and import counts only.

## Problem

v2 ends importing on Today (`use-connect.ts`, `useImport`: `leave('/')`), counts only 30 days (`getHistoryCount(type)`), and has no step 4. B2 adds the Done screen and the Health Connect history grant.

## Needed from earlier units

Merged code wins on every name and shape; the u7 rows below are u7's binding spec. If the merged u7 code lacks C1 to C4, stop and report the unit blocked: seam work is not u9's.

| id | from | capability |
|---|---|---|
| C1 | u7 | `pastData` on a granted `HealthAccess`: `notOffered` (iOS), `offered` (Android, until asked), `requested` (asked once; the library never reports a grant) |
| C2 | u7 | `requestPastData()`: resolves the new access, rejects when Health Connect is unavailable or the request fails |
| C3 | u7 | `getHistoryCount(type, { since })`; without `since` the last 30 days; a refused older read falls back to 30 days inside the seam |
| C4 | u7 | `FakeSource`: `offered`, then `requested` after C2; `new FakeSource({ history: 'long' })` gives the artboard counts when `since` is passed |
| C5 | u2 | the iOS first-insight demo line in the labs report (`summary.firstInsight` in u2's spec) |
| C6 | u8 | the connect steps, the `?platform=ios` dev override on connect and importing, `StepHeader` and the `connect-ios-import` render state and flow as u8 leaves them |

## Change

- New route `/connected` (thin) renders `DoneScreen`. Importing, once all rows finish, replaces itself with `/connected`. "Continue in background" / "Explore while it finishes" still goes to `/` at once (it means leave; the prototype's jump to Done is not followed), and "Not now" still goes to `/activity`.
- Count window (Q6): the start date is `report.tests[0].drawnOn` when the OS is iOS, or `pastData` is `requested`. Otherwise, or when the labs report rejects, no `since` is passed. `pastData` arrives with the access read, so there is no separate past-data read. Importing and Done use the same rule. No other caller changes.
- Done reads its own four counts (steps, workouts, heart rate, sleep) with TanStack Query under `['health', 'historyCount', type, from]`. No counts travel in route params, and nothing is persisted.

### Approaches

1. **Done reads the counts itself (chosen).** It is correct after "Allow past data", works from a deep link, and keeps health counts out of URLs.
2. Pass importing's rows as route params. Rejected: health values in a URL, and stale after the grant.
3. Seed the query cache from importing. Rejected: couples the two screens to save one cheap read.

### State (D3)

`useDone()` in `use-connect.ts` returns a union: `checking` (access unknown: empty themed view) or `ready` with `tiles`, `past` (`hidden` | `offered` | `requesting` | `failed`) and `insight`. Each tile is `reading` | `found` | `missing`. Access not `granted`, or a rejected check, goes to `/activity` and starts no read.

### Screen

Layout, sizes and colours come from the `isDone` block. Existing theme tokens: `StatusColors.excellent` (step label), `colors.lineStrong` (card border), `colors.accent` (card button), `colors.textSoft` or the token that holds `#C9CACF` (insight), `colors.accentLight` (main button).

- Header: four lit dashes, accessibility label `Step 4 of 4`, no "Not now".
- `STEP 4 OF 4 · CONNECTED`; title `{source} is connected`.
- Two-column grid: `STEPS` (days), `WORKOUTS` (no unit), `HEART RATE` (days), `SLEEP` (nights); a count of 1 is singular. While reading the value is `…`. Missing values use the unit-size muted text: `No data` (empty), `Not shared` (permissionDenied), `Not read` (rejected).
- Past-data card (Android, only while `pastData` is `offered`): `Bring in older history`; `Health Connect shares the last 30 days unless you allow past data. Your earlier tests go back to {month}.` with `{month}` = `monthName(tests[0].drawnOn)` (drop the second sentence without a report); button `Allow past data`. The seam cannot detect a Health Connect without the feature, so Android shows the card until asked once.
- Failure line under the button: `Couldn't open Health Connect. Try again.`
- Insight, first match wins:

| condition | text |
|---|---|
| demo (fake) health source, report available, and iOS or `pastData` `requested` | the C5 line |
| past-data card shown | `Your first insight arrives after a week of data, or right away if you allow past data.` |
| otherwise | `Your first insight arrives after a week of data.` |

- Bottom button `See my plan` goes to Today (`router.dismissTo('/')`). The artboard links to Activity; the unit row and CHANGES B2 say Today.

"Demo source" is `repository instanceof FakeSource`, checked in the hook only.

The iOS artboard's 612 / 148 / 598 / 401 are demo numbers (more days than February to December holds). Only the long-history fake (C4) shows them; real sources show what C3 returns. The iOS importing artboard's `612 DAYS` / `148 SESSIONS` (left to u9 by u8) are the same demo numbers.

The long fake is wired without touching `fake-source.ts`: `scenario.ts` flags gain `history?: 'long'`, and `_layout.tsx` provides one module-level `new FakeSource({ history: 'long' })` instead of the app repository while the active (dev-only) scenario carries it.

## Acceptance criteria

- **AC 1** When every import row has finished (found or not), `['health']` queries are reset and the app replaces importing with `/connected`, once. A dev `?platform=ios` on importing is carried over.
- **AC 2** "Continue in background" / "Explore while it finishes" goes to `/` and "Not now" to `/activity`; late reads never navigate to `/connected`. Importing without access still goes to `/activity`.
- **AC 3** Importing and Done pass the first test date as `since` on iOS and on Android with `pastData` `requested`; they pass none with `offered` or `notOffered` on Android. When the labs report rejects, no `since` is passed and the counts and navigation still finish, on importing and on Done. A rejected access read starts no count (AC 2, AC 5).
- **AC 4** Done shows the header, step label, platform title and four tiles with the labels, units, singulars and the `reading` / `No data` / `Not shared` / `Not read` forms above. One failed read never blanks the others. There is no "Not now".
- **AC 5** `/connected` without granted access, or with a rejected check, goes to `/activity` and reads no count.
- **AC 6** The card shows only on Android with `pastData` `offered`. It is absent on iOS, with `notOffered` or `requested`, and while access is unknown.
- **AC 7** "Allow past data" calls `requestPastData` once and is disabled while pending. Resolved: `['health']` queries are invalidated (Done never blanks), the card hides because `pastData` is `requested`, and the counts are read again with the February `since` (the seam falls back to 30 days if that read is refused). Rejected: the failure line shows, the card stays and pressing again retries. A late answer never navigates.
- **AC 8** The card names the first test's month (`February` with the fixtures); without a report the sentence is absent.
- **AC 9** The insight follows the table: a non-fake repository never shows the C5 line, on either platform.
- **AC 10** "See my plan" goes to `/` once and requests nothing.
- **AC 11** A repository rejecting with `new Error('MARKER')` never puts `MARKER` on screen, and `bash -c '! grep -rniE "console\.|AsyncStorage|SecureStore|secure-store" src/features/connect'` finds nothing that u9 added.
- **AC 12** Render states `connect-done` (Android: 30 / 11 / 30 / 27, card, neutral line) and `connect-done-ios` (612 / 148 / 598 / 401, no card, demo line) exist, and `connect-ios-import` shows `612 DAYS` and `148 SESSIONS` with heart rate and sleep still reading.
- **AC 13** The history count receives exactly the `drawnOn` `YYYY-MM-DD` string as its start date, and a first test on `2026-02-01` still reads `February` under `TZ=America/Sao_Paulo`.
- **AC 14** `requestPastData` is called zero times by importing, by mounting Done, and by every exit from either screen unless `Allow past data` was pressed.

## Edge and trap domains (build.md §11)

- **Health data:** library calls stay in `src/shared/health/`. Counts live only in the query cache. About 30 days or less on Android is normal, also after asking: a refusal cannot be seen.
- **Date/TZ:** the start date is the report's `YYYY-MM-DD` passed through as a local date; never `new Date('YYYY-MM-DD')`.
- **Permissions config:** `app.json` is u7's. u9 requests the history permission only on the button press.
- **Retry:** only the user's second press retries C2.
- **Device-only (declared skip):** the real history permission sheet, 30-day counts after refusing it, real long-window counts, and all of iOS.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | connect-done | 0,56,780,308 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDone.png | baseline | Four lit dashes with no Not now, a green STEP 4 OF 4 label and the title Health Connect is connected on two lines |
| V2 | connect-done | 0,396,780,356 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDone.png | baseline | A two by two grid reading steps 30 days, workouts 11, heart rate 30 days and sleep 27 nights |
| V3 | connect-done | 0,764,780,424 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDone.png | baseline | A bordered Bring in older history card with an outlined Allow past data button, then the first insight sentence |
| V4 | connect-done | 0,1520,780,136 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDone.png | baseline | A full width violet See my plan button at the bottom |
| V5 | connect-done-ios | 0,56,780,252 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSDone.png | baseline | Four lit dashes, a green step label and the title Apple Health is connected on one line |
| V6 | connect-done-ios | 0,324,780,360 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSDone.png | baseline | A two by two grid reading 612 days, 148, 598 days and 401 nights |
| V7 | connect-done-ios | 0,706,780,814 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSDone.png | baseline | The Zone 2 first insight sentence directly under the grid, no past data card and empty space below |
| V8 | connect-done-ios | 0,1520,780,136 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSDone.png | baseline | A full width violet See my plan button at the bottom |
| V9 | connect-ios-import | 0,440,780,604 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSImport.png | baseline | Steps reads 612 DAYS and workouts 148 SESSIONS in green, heart rate and sleep are reading and VO2 max is queued |
| G1 | connect-import | 0,0,780,1688 | base | baseline | The importing screen looks as before, with three lit dashes and Not now |
| G2 | connect-android | 0,0,780,1688 | base | baseline | The connect intro looks as before, with one lit dash and Not now |

## Implementation

Run from the worktree root after profile §4 provisioning. Follow superpowers:test-driven-development. Before any Expo API use, read https://docs.expo.dev/versions/v58.0.0/sdk/router/. Do not build or install an APK.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | none | Read the merged `src/shared/health/`, `src/shared/labs/{types,fixtures}.ts`, `src/features/connect/`, `src/shared/visual/scenario.ts`, `src/app/_layout.tsx`. Map C1 to C6 to real names. Render G1 and G2 as the base before any edit (V9 compares with the design, not a base) | `bash scripts/visual/render.sh connect-import connect-android`; copy per profile §23 Guard capture |
| 2 | `src/features/connect/components/__tests__/done-screen.test.tsx` (new) | Failing tests for AC 4 to 11. Harness as `connect-flow.test.tsx` (`expo-router` mock, `Object.assign(new FakeSource(), over)`) plus `LabsRepositoryProvider` with a stub resolving the fixture report and one rejecting. Cover AC 13 (assert the exact argument; a report whose first test is `2026-02-01`) and AC 14 (spy on `requestPastData` across mount, `See my plan` and the no-access exit). A "real" repository for AC 9 is a plain object delegating to a `FakeSource`, so `instanceof` is false | `CI=1 npx jest src/features/connect` fails: module not found |
| 3 | `connect-flow.test.tsx` and any u8 test that finishes an import | Wrap importing mounts in the labs provider. All-rows-finished cases now expect `router.replace('/connected')` (with params under the iOS override) and no `dismissTo('/')`. Add AC 3 cases asserting the start date passed to C3. Leave and no-access cases keep their targets and assert `requestPastData` was never called (AC 14); a rejecting labs report still finishes on `/connected` (AC 3) | new cases fail |
| 3b | `src/features/connect/components/__tests__/launch-router.test.tsx` | In `routes` (lines 36-48) add `connected` from `@/app/connected`. In the iOS connect case (lines 71-82, as u8 leaves it) get past the labs read (mock `create-labs-repository` to resolve the fixture report at once, or advance timers further), expect `/connected`, press `See my plan`, settle, expect `/`; the rest of the case stays | fails until step 8 |
| 4 | `src/features/connect/hooks/use-connect.ts` | One helper for the window rule, used by `useImport` and `useDone`; read the report only when a start date is wanted, via `LABS_QUERY_KEY`'s query (`queryClient.fetchQuery` in importing, `useQuery` in Done, `retry: false`). `useImport` takes `pastData` from the access it already reads; on finish, reset `['health']`, then replace with `/connected` through the existing one-way-out guard. Add `useDone()`: its own access query under `['health', ...]` (it carries `pastData`), four count queries enabled once access and any wanted report have settled, `allowPastData()` with a pending ref, `finish()`. Reuse u8's OS override | |
| 5 | `src/features/connect/components/step-header.tsx` | `step` accepts 4; `onSkip` optional, no button when absent; header height unchanged. Keep u8's additions | |
| 6 | `src/features/connect/components/done-screen.tsx` (new) | The screen above: scrollable, `flexGrow` spacer, button pinned to the bottom with safe-area padding, padding 24/20/24; grid cells 50% wide with 16 vertical padding and a bottom line | step 2 tests pass |
| 7 | `src/features/connect/components/importing-screen.tsx` | Only what step 4 needs (pass the OS or leave target through); no visible change | step 3 tests pass |
| 8 | `src/app/connected.tsx` (new), `src/app/_layout.tsx` | Route returns `<DoneScreen />`; register `<Stack.Screen name="connected" />` beside `importing` | `npx tsc --noEmit` clean; regenerate typed routes if stale, never cast to `any` |
| 9 | `src/shared/visual/scenario.ts`, `src/app/_layout.tsx`, `src/shared/visual/__tests__/scenario.test.ts` | Failing scenario test first, resolving both new entries (route, params, flags) and the changed `connect-ios-import`. Add flag `history?: 'long'`. `scenarios`: `connect-done` `{ route: '/connected', flags: { network: 'online' } }`; `connect-done-ios` `{ route: { pathname: '/connected', params: { platform: 'ios' } }, flags: { network: 'online', history: 'long' } }`; add `history: 'long'` to u8's `connect-ios-import`, keeping its route and its mid-read `health` flag. `_layout.tsx` provides the long fake as described under Screen | `TZ=America/Sao_Paulo CI=1 npx jest src/shared/visual src/features/connect` passes |
| 10 | `.maestro/visual/connect-done.yaml`, `connect-done-ios.yaml` (new), `connect-ios-import.yaml` (u8's) | New flows copy `connect-android.yaml` and wait for the last content to arrive. `connect-done`: title, then `.*go back to February.*`, then `.*27.*` and `.*nights.*`. `connect-done-ios`: title, then `.*401.*`, `.*nights.*` and `First insight.*`. `connect-ios-import`: add waits for `612 DAYS` and `148 SESSIONS` | `bash scripts/visual/render.sh connect-done connect-done-ios connect-ios-import connect-import connect-android` exits 0; compare per the table |
| 11 | none | Profile §5 gates 1 to 4, the AC 11 grep, the header `verify:`, then commit `feat: connect done screen with past data` | `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"` then `rm -rf .cache/export`; verify exits 0 |
