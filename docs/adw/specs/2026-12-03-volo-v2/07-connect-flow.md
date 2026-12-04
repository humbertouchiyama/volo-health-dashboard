```yaml
unit: u7
intent: volo-v2
depth: D2
packaging: chain A / sub-PR 7
after: [u4, u5, u6]
verify: bash -c 'for f in src/features/connect/components/__tests__/connect-flow.test.tsx src/shared/health-blocked/__tests__/blocked-view.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/features/connect src/shared/health-blocked src/shared/health src/shared/visual src/shared/ui && npx tsc --noEmit'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (Connect, ConnectIOS, ConnectImport, StateHealth, StateNoHC; ConnectSystem is the system sheet stand-in, no screen)

# u7: Connect flow and the blocked Activity states

## Handoff decisions

- Q6 — Opening the app without health access: show Connect once per launch, "Not now" goes to Activity and never loops back (decided).
- Q7 — The 12 units build strictly one after another (`after` edges) (decided).

## Approved answers

- **Q1:** the app also reads workouts, distance and VO2 max. u4 declares and requests them; u7 adds no permission. The import list shows Workouts and VO2 max; VO2 max with no data shows no value.
- **Q3:** "Why Volo asks for this" and "Log workouts by hand instead" are drawn as designed, with no action.

## Problem

After u3 no screen asks for health access, and nothing tells the user that access is off or that Health Connect is missing. v2 needs the onboarding (intro, importing) and the two blocked states.

## Change

- `/connect`: one intro screen, copy by platform (Health Connect on Android, Apple Health on iOS), "STEP 1 OF 4".
- `/importing`: five read rows with live status, "STEP 3 OF 4", then straight to Today. No done screen, no choose-data screen.
- Activity tab: when access is off or Health Connect is missing, it draws the blocked view. Otherwise it keeps what u2 put there (u11 fills it).
- At launch on Today without access, the app opens `/connect` once per process.

### Approaches

1. **Blocked state derived from a real access read (chosen).** The Activity tab is right after a decline, a revoke in system settings, or a later grant.
2. A "declined" flag passed from Connect to Activity. Rejected: goes stale and needs storage.
3. A separate declined screen. Rejected: the brief cuts it; it is the Access denied state.

For first run: a per-process redirect (chosen) over a stored "onboarded" flag (new storage) and over no entry at all (the intro would be unreachable until u11's source line).

## Health seam (u4's contract, u5's iOS source)

u7 uses u4's names as merged: `getAccess()` / `requestAccess()` returning `HealthAccess` (`granted`, `denied`, `notInstalled`, `updateRequired`, `unsupported`; neither throws for availability), `getHistoryCount(type: HistoryType)` (last 30 local days) and `openSettings()`. On iOS `denied` means never requested, because HealthKit hides denials.

u4 has no last-data date, so u7 adds one required member to `HealthRepository`:

```ts
getLastDataDate(): string | null; // local YYYY-MM-DD, in memory only (u7 spec)
// src/shared/health/last-data-date.ts: latest local date holding any value in the week
export function lastDataDate(week: HealthWeek): string | null;
```

- `HealthConnectSource` and `HealthKitSource` (u5 is on the base) keep `lastDataDate(data)` of their latest `ok` `getWeek` in a field, and return `null` before one. An `empty` or denied read never clears it.
- `FakeSource` returns `2026-11-26` when its active scenario is `permissionDenied` and access has not been requested, else `null`.
- The date counts `ActivityDay.date` with non-null `steps` or `heart`, `Workout.date`, and `toLocalDate(new Date(sleep.end))`.

```ts
// src/shared/health-blocked/use-health-access.ts
export type BlockedKind = 'denied' | 'notInstalled' | 'unsupported';
export type HealthAccessState =
  | { status: 'checking' }
  | { status: 'granted' }
  | { status: 'blocked'; kind: BlockedKind; lastData: string | null; openSettings(): void }
  | { status: 'error'; retry(): void };
export function useHealthAccess(options?: { enabled?: boolean }): HealthAccessState;
```

Query key `['health', 'access']`, `retry: false`. It refetches when `AppState` becomes `active`. `notInstalled` and `updateRequired` map to kind `notInstalled`; `denied` and `unsupported` keep their names. Only a rejected `getAccess()` is `error`.

Later units (u11) reuse `HealthGate`, `BlockedView` and `sourceName` from `src/shared/health-blocked/`.

## Copy

`{source}` is `Health Connect` (Android) or `Apple Health` (iOS). Layout, sizes and colours come from the `.dc.html` files; they are truth for the SVG labels (`HC` / `HEALTH`) the PNGs miss. The wide gaps around `{source}` in the "Read only" line of the PNG are an exporter artefact: draw one normal sentence.

- Intro and importing: exactly the `isIntro` and `isImport` blocks of `Connect.dc.html`, including the four progress dashes (1 lit on intro, 3 on importing), accessibility label `Step 1 of 4` / `Step 3 of 4`, and "Not now".
- Blocked view: `StateHealth.dc.html`, `K.denied` and `K.nohc`, under the title "Activity" with the amber source line, "WHAT STILL WORKS" and the two buttons. The Android denied body is not the design's: it is exactly `Volo has no access in Health Connect. Allow it to see your activity.`, true after a first refusal and after a revoke (owner change 2026-12-04).
- "last data": `Weekly plan paused · last data 26 NOV` when the date is known; `notInstalled` with no date shows `last data NONE`; `denied` with no date shows only `Weekly plan paused` (never claim there was no data).
- iOS denied (not drawn; it means never asked, so never say access was turned off): source line `APPLE HEALTH · NOT CONNECTED`, title as Android, body `Volo doesn't have access to Apple Health yet. Connect it and your activity shows up here.`, primary button `Connect Apple Health`; "WHAT STILL WORKS" and the secondary button as Android.
- `unsupported`, iOS only (not drawn): source line `APPLE HEALTH · NOT AVAILABLE`, title `Apple Health isn't available`, body `This device does not support Apple Health.`, no primary button, no secondary button.
- Connect failure: `Couldn't open {source}. Try again.` above the button.
- Access check failure: `Something went wrong while reading your data. Nothing was changed. Try again.` with a `Try again` button.

## Acceptance criteria

- **AC 1** `/connect` shows the intro with platform copy for Android and iOS. In `__DEV__` only, `?platform=ios` forces the iOS copy.
- **AC 2** "Connect {source}" calls `requestAccess()` once; the button is disabled while it is pending. Status `granted` resets `['health']` queries and replaces the screen with `/importing`.
- **AC 3** Any other status (`denied`, `notInstalled`, `updateRequired`, `unsupported`) resets `['health']` queries and goes to `/activity`. A rejection stays on `/connect` with the failure line, and pressing again retries.
- **AC 4** "Not now" on either screen goes to `/activity` without requesting anything. The tab shows what real access says.
- **AC 5** `/importing` lists Steps, Workouts, Heart rate, Sleep, VO₂ max in that order and runs at most two reads at once, started in list order. Rows are `QUEUED`, `READING…`, or finished.
- **AC 6** Each row is one `getHistoryCount(type)` call. Finished text: Steps `N DAYS` (days with steps), Workouts `N SESSIONS`, Heart rate `N DAYS`, Sleep `N NIGHTS`, VO₂ max `1 VALUE`. `empty`: `NO DATA`; `permissionDenied`: `NOT SHARED`; rejected: `NOT READ`. Only a row with data is green with a full bar; the other three are muted with an empty bar. One failed row never stops the others.
- **AC 7** When all rows finish, `['health']` queries are reset and the app goes to `/`, once.
- **AC 8** "Continue in background" goes to `/` at once. A read or permission answer that arrives after the user left never navigates.
- **AC 9** `/importing` opened without access goes to `/activity` and starts no read.
- **AC 10** Activity tab: each blocked kind (`denied`, `notInstalled` from either Android status, `unsupported`) draws its view; `granted` draws u2's content; `checking` draws an empty themed view; `error` draws the failure copy and retry.
- **AC 11** The denied primary button is chosen by platform: Android calls `openSettings()`; iOS pushes `/connect`. Android not-installed primary button opens `market://details?id=com.google.android.apps.healthdata`, falling back to `https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata`; if both reject, nothing happens. `unsupported` has no button. Secondary buttons do nothing.
- **AC 12** Returning to the app after granting access in system settings replaces the blocked view without a restart.
- **AC 13** At process start, if the first path is `/` and access resolves blocked with kind `denied` or `notInstalled`, the app replaces it with `/connect`, once. No redirect on another first path, on `granted` or `unsupported`, on a failed check, or while a dev visual scenario is active. "Not now" never loops back.
- **AC 14** Five render states exist: `connect-android`, `connect-ios`, `connect-import`, `activity-denied`, `activity-nohc`.
- **AC 15** `getLastDataDate` behaves as in the seam for all three sources. The denied view shows `2026-11-26` as `26 NOV` west of UTC too: `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health-blocked src/shared/health` passes.
- **AC 16** A repository rejecting with `new Error('MARKER')` never puts `MARKER` on `/connect`, `/importing` or the Activity tab, and `bash -c '! grep -rn "console\." src/features/connect src/shared/health-blocked src/shared/health'` passes.
- **AC 17** Nothing is persisted: `bash -c '! grep -rniE "AsyncStorage|SecureStore|secure-store|SQLite" src/features/connect src/shared/health-blocked'` passes.

## Edge and trap domains (build.md §11)

- **Health data:** all library calls stay in `src/shared/health/`. Importing keeps only counts, in component state. Partial grants count as connected. About 30 days of Health Connect history (or less) is normal, not an error. iOS denial surfaces as `NO DATA` rows and must not break.
- **Storage:** nothing is persisted: no "onboarded" flag, no last-data date, no import result. The query cache and a source field are the only holders, so after a process restart the date is unknown.
- **Logging:** no `console.` line. Native error text is never shown.
- **Date/TZ:** the window is 30 local calendar days ending today. `getLastDataDate` is date-only: format with `formatDayMonth(date).toUpperCase()`, never `new Date('YYYY-MM-DD')`. The one instant used (sleep end) becomes a day with `toLocalDate(new Date(instant))`.
- **Sync/retry:** no queue, no automatic retry. "Continue in background" means the started promises run on while the process lives; nothing resumes after a kill.
- **Permissions config:** `app.json` is not touched; no new permission.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | connect-android | 0,0,780,1688 | Connect.png | baseline | Intro with two ring groups labelled HC, VOLO and BLOOD, one lit step dash, and a violet "Connect Health Connect" button |
| V2 | connect-ios | 0,0,780,1688 | ConnectIOS.png | baseline | Same intro in Apple Health wording, left rings labelled HEALTH |
| V3 | connect-import | 0,0,780,1688 | ConnectImport.png | baseline | Three lit dashes, steps and workouts green (30 DAYS, 11 SESSIONS), heart rate and sleep reading, VO₂ max queued |
| V4 | activity-denied | 0,0,780,1688 | StateHealth.png | baseline | Activity tab saying access is off, last data 26 NOV, "Open Health Connect" button |
| V5 | activity-nohc | 0,0,780,1688 | StateNoHC.png | baseline | Activity tab saying Health Connect needs installing, last data NONE, "Get it on Google Play" button |
| G1 | shell-today | 0,0,780,1688 | base | baseline | Today is unchanged and no Connect screen appears over it |

## Implementation

Run from the worktree root after profile §4 provisioning. Follow superpowers:test-driven-development. u1 to u6 are on the base: their names win over any guessed here. Before any Expo API use, read https://docs.expo.dev/versions/v58.0.0/sdk/router/ and `.../sdk/linking/`.

| # | Files | Change | Command / expected |
|---|---|---|---|
| 1 | none | Read `src/shared/health/{health-repository,types,fake-source,health-connect-source,healthkit-source}.ts`, `src/shared/visual/scenario.ts`, `.maestro/visual/smoke.yaml`, `src/constants/theme.ts`, `src/app/_layout.tsx`, `src/app/(tabs)/activity.tsx`, `src/shared/ui/__tests__/shell.test.tsx`, `src/shared/labs/__tests__/root-layout.test.tsx`, profile §23. Render G1 as the base (§23 Guard capture) before any edit | G1 base image exists |
| 2 | `src/shared/health/{health-repository,last-data-date,health-connect-source,healthkit-source,fake-source}.ts`, `__tests__/last-data-date.test.ts` and the three source tests | Failing tests first: `lastDataDate` (steps only, workout newer than steps, sleep ending after local midnight, empty week gives `null`); each real source returns `null` before a read, the date after an `ok` `getWeek`, and keeps it after an `empty` or denied one; `FakeSource` per the seam (via `setActiveScenario`, reset in `afterEach`). Then add the interface member, helper and three implementations | `CI=1 npx jest src/shared/health` passes |
| 3 | `src/shared/health-blocked/__tests__/blocked-view.test.tsx` | Failing tests for AC 10 to 12 and 15 to 16 (block A harness): each state of `HealthGate`, including `updateRequired` and `unsupported`; exact copy for denied, nohc, iOS denied, unsupported; the three "last data" forms with `2026-11-26` giving `26 NOV`; `os="android"` primary calls `openSettings` once; `os="ios"` pushes `/connect` and never calls it; `expo-linking` `openURL` market then https then swallow; secondary press navigates nowhere; rejected `getAccess` with `MARKER`; emitting `AppState` `active` re-reads and shows children | `CI=1 npx jest src/shared/health-blocked` fails: module not found |
| 4 | `src/shared/health-blocked/use-health-access.ts` | `useHealthAccess` as typed in the seam, with `useQuery` over `getAccess()`; `lastData` from `repository.getLastDataDate()`; `openSettings` calls `repository.openSettings()`; `AppState.addEventListener('change')` refetches on `active` and is removed on unmount | |
| 5 | `src/shared/health-blocked/blocked-view.tsx` | Export `sourceName(os)`; presentational `BlockedView({ kind, os, lastData, onPrimary })`; `HealthGate({ children, os = Platform.OS })` that switches on `useHealthAccess()` and owns the AC 11 actions, branching on `os` (`openSettings()`, `router.push('/connect')`, `Linking.openURL` from `expo-linking`). Safe area top, scrollable, buttons pinned to the bottom (52 and 48 high). The tab bar is u2's | step 3 tests pass |
| 6 | `src/features/connect/components/__tests__/connect-flow.test.tsx` | Failing tests for AC 1 to 9, 13 and 16 (block A harness): each `requestAccess` status; each row result; hold `getHistoryCount` unresolved to assert two-at-a-time, `QUEUED`, "Continue in background" and late answers not navigating; one rejection with `MARKER` gives `NOT READ` and no `MARKER`; LaunchGate cases of AC 13 | fails: module not found |
| 7 | `src/features/connect/hooks/use-connect.ts` | `useConnect(): { os; phase: 'idle' \| 'requesting' \| 'failed'; connect(): void; skip(): void }`. `useImport(): { rows: ImportRow[]; leave(to: '/' \| '/activity'): void }` with the row type of block B and a two-worker pool over the five `HistoryType`s in list order, each calling `getHistoryCount`. `LaunchGate(): null` for AC 13: captures the first `usePathname()`, calls `useHealthAccess({ enabled })` only when it is `/`, skips while `useActiveScenario()` is not `null`, decides once through a module-level flag with a test-only reset. A ref guards every navigation after leave or unmount. Exits use `router.dismissTo`; intro to importing and the launch redirect use `router.replace` | |
| 8 | `src/features/connect/components/connect-screen.tsx` | Intro per `Connect.dc.html` `isIntro`: dashes, "Not now", `react-native-svg` rings and three labels, texts, R and C lines, button. Export the dash header for reuse by importing. `os` from `useConnect` (AC 1 override via `useLocalSearchParams`) | |
| 9 | `src/features/connect/components/importing-screen.tsx` | Per the `isImport` block: rows with 2 px bar. Reading bar width is indicative (no real progress exists): Heart rate 64%, Sleep 30%, others 50%; queued 0%. Bar and status colours per AC 6; "Continue in background" outlined button | step 6 tests pass |
| 10 | `src/app/connect.tsx`, `src/app/importing.tsx` | Each returns its screen, nothing else | |
| 11 | `src/app/(tabs)/activity.tsx` | Wrap what u2 renders in `<HealthGate>` | |
| 12 | `src/app/_layout.tsx` | Register `connect` and `importing` stack screens; render `<LaunchGate />` beside the `Stack`, inside the query and repository providers and u2's font guard. Keep u1's and u6's additions | `npx tsc --noEmit` clean; if typed routes are stale, regenerate as §23 or u2 does, never cast to `any` |
| 13 | `src/constants/theme.ts` | Use u2's `useColors`, `StatusColors` and `Fonts` (one family per weight, never `fontWeight`): violet button `accentLight`, violet text `accent`, `#2A2B30` `lineStrong`, `#C9CACF` `textSoft`, amber `warn`, green `StatusColors.excellent`. Add a token only for a design value with none (`#A3A5AC`, `#3A3B40`) | |
| 14 | `src/shared/visual/scenario.ts`, `src/shared/health/fake-source.ts` and their tests | `FakeSource` already reads `flags.health`. Add only: `FakeHealthScenario` value `'importing'`, which behaves as `ready` except `getHistoryCount('heartRate')` and `('sleep')` never settle (test: access granted, steps 30, workouts 11, those two still pending). Add `scenarios` entries, all `network: 'online'`: `connect-android` `/connect`; `connect-ios` `{ pathname: '/connect', params: { platform: 'ios' } }`; `connect-import` `/importing`, `health: 'importing'`; `activity-denied` `/activity`, `health: 'permissionDenied'`; `activity-nohc` `/activity`, `health: 'notInstalled'` | `CI=1 npx jest src/shared/visual src/shared/health` passes |
| 15 | `.maestro/visual/{connect-android,connect-ios,connect-import,activity-denied,activity-nohc}.yaml` | One flow per state, copied from `smoke.yaml`, deep linking its scenario and waiting for its title text | `bash scripts/visual/render.sh connect-android connect-ios connect-import activity-denied activity-nohc shell-today` exits 0; run the §23 compare per the table |
| 16 | `src/shared/ui/__tests__/shell.test.tsx`, `src/shared/labs/__tests__/root-layout.test.tsx` | The root layout now has `LaunchGate`, and under Jest the real factory can answer `denied`. In the shell test add the block C mock so access is granted; its assertions stay. If the labs layout test fails on its partial `expo-router` mock, mock `@/features/connect/hooks/use-connect` there with `LaunchGate: () => null` | `CI=1 npx jest src/shared/ui src/shared/labs` passes |
| 17 | none | Gates 1 to 4, the AC 15 to 17 commands, the header `verify:`, then commit `feat: connect flow and blocked activity states` | `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"` then `rm -rf .cache/export`; verify exits 0 |

Block A, shared test harness shape (each test file; `render` is awaited, as in v1's screen tests):

```tsx
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  usePathname: jest.fn(() => '/'),
}));
// Overrides sit on a real FakeSource, so new interface members never break the stub.
const repo = (over: Partial<HealthRepository>) => Object.assign(new FakeSource(), over);
// Wrap in QueryClientProvider and HealthRepositoryProvider; clear each client in afterEach.
```

Block B:

```ts
export type ImportRow = { id: HistoryType; label: string } & (
  | { status: 'queued' }
  | { status: 'reading' }
  | { status: 'found'; summary: string }
  | { status: 'missing'; summary: 'NO DATA' | 'NOT SHARED' | 'NOT READ' }
);
```

Block C (`shell.test.tsx`):

```ts
jest.mock('@/shared/health/create-health-repository', () => ({
  createHealthRepository: () => new (jest.requireActual('@/shared/health/fake-source').FakeSource)(),
}));
```

Declared skip: the real permission sheet, a real import, revoke and return, the Play Store link and all of iOS are checked on a device by the owner.
