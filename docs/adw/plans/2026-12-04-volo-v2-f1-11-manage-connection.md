# Manage connection Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** A `/manage` screen, opened from the Activity source lines (and from the blocked view
when stopped), that shows which types Volo reads, offers past data (Android), opens system
settings, and disconnects / stops reading.

**Architecture:** Thin route `src/app/manage.tsx` → `ManageScreen` + its `DisconnectSheet`
(one file, features/connect/components) → `useManage()` (features/connect/hooks) →
`HealthRepository` as u7 extends it. One union state. Stopped is only ever
`getAccess()` → `{ status: 'denied', stopped: true }`.

**Tech Stack:** Expo SDK 58, Expo Router (typed routes), TanStack Query, jest-expo + RNTL, Maestro.

**Spec:** `docs/adw/specs/2026-12-04-volo-v2-f1/11-manage-connection.md`. Every copy string,
colour and AC number below comes from it; copy not in the spec comes verbatim from
`/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/ConnectManage.dc.html`.

## Global Constraints

- Binding seam: `docs/adw/specs/2026-12-04-volo-v2-f1/07-health-seam.md` "Interface". No
  connection-store import in u11; no read/clear-stopped methods.
- `CONNECT_TYPES` (u8) from `@/features/connect/hooks/use-connect`; u10's `openManage` in
  `activity-screen.tsx`. Read the merged code first; merged names win over this plan.
- Production files are exactly the spec's eight. A ninth needs the caller's approval.
- Colours: green `StatusColors.excellent`; amber `colors.warn`; red `colors.crit`; card border
  `#3A2522` (local constant, `// ConnectManage.dc.html`); primary `colors.accentLight`; links `colors.accent`.
- Comment rule: one terse line + spec ref. No `console.*`. No feature-to-feature import
  (`features/activity` ↔ `features/connect`); `syncAge` lives in `shared/health-blocked`.
- Before every `npx tsc --noEmit`: regenerate typed routes with
  `npx expo export --platform android --output-dir "$WT/.cache/export"`, then delete `.cache/export`.

## Review Focus

1. Double tap on confirm / Allow / Start reading again while pending → one call (Tasks 3, 2).
2. `disconnect` rejects with the flag already saved → `['health']` still reset, the view follows
   the next read (Task 3).
3. Manage unmounts mid-`disconnect` → reset still runs, no state update, no navigation (Task 3).
4. A week query that is pending or errored (`dataUpdatedAt` 0) must not print `SYNCED` (Task 2).
5. iOS override on an Android device: presence, not grants; no HISTORY (Task 2).

**Order:** typed routes reject `'/manage'` until `src/app/manage.tsx` exists: Tasks 0, 2, 3, 1, 4, 5, 6.

---

### Task 0: Base renders

- [ ] Before any code edit, in the clean worktree:
  `bash scripts/visual/render.sh activity activity-denied` and copy both PNGs to
  `<main checkout>/.claude/adw/visual/volo-v2-f1/base/u11/` (profile §23 Guard capture, rows G1, G2).
  Expected: exit 0, two files.

### Task 2: `useManage` state

**Files:**
- Create: `src/features/connect/hooks/use-manage.ts`
- Test: `src/features/connect/components/__tests__/manage-screen.test.tsx` (harness from
  `connect-flow.test.tsx:1-60`: `repo(over)` = `Object.assign(new FakeSource(...), over)`,
  `deferred`, `QueryClient` with `gcTime: Infinity`; stopped fake =
  `new FakeSource({ store: memoryConnectionStore({ stopped: true }) })`)

**Interfaces:**
- Consumes: u7 `getAccess`, `requestAccess`, `requestPastData`, `disconnect`,
  `getHistoryCount(CountType)`, `getLastDataDate`, `openSettings`, `DISCONNECT_FAILED`;
  `HEALTH_WEEK_KEY`; `CONNECT_TYPES`; `formatDayMonth`; `syncAge` (Task 1, write it here first if
  Task 1 has not landed: it moves with Task 1's commit).
- Produces:

```ts
export type ManageOs = 'android' | 'ios';
export type ManageRow = { id: string; label: string; use: string; status: 'ALLOWED' | 'OFF' | 'DATA SEEN' | 'NO DATA YET' };
export type ManageState =
  | { status: 'loading' }
  | { status: 'error'; retry(): void }
  | { status: 'connected'; os: ManageOs; source: string; statusLine: string; head: string; rows: ManageRow[];
      history: { offered: boolean; pending: boolean; error: string | null; allow(): void };
      settings: { error: string | null; open(): void };
      disconnect(): Promise<void> } // rejects DISCONNECT_FAILED; resets ['health'] either way
  | { status: 'stopped'; os: ManageOs; source: string; statusLine: string;
      resume: { pending: boolean; error: string | null; run(): void } }; // Android run = push /connect
export const MANAGE_KEY = ['health', 'manage'] as const;
export function useManage(): ManageState;
```

- [ ] **Step 1: Failing tests** (through `<ManageScreen />` once Task 3 exists; first a probe
  that prints the state without functions). One test per spec AC: 2, 3, 4 (incl. one rejected
  count → that row only), 5 (seed a week query 8 min old with `jest.spyOn(Date, 'now')`; then a
  pending week query and an errored one → `'CONNECTED'`), 6 (incl. "hides once requested",
  disabled while pending, rejection line then retry), 10 status line (`'DISCONNECTED · LAST DATA NOV 26'`
  and `'DISCONNECTED'`), 11 iOS (`granted` → connected; `denied` → line; rejection → line;
  double press → one call), 12 (each non-granted status → `dismissTo('/activity')`), 13, 14
  (emit `AppState` `change` → `active`; `refetchQueries` spy called with `{ queryKey: ['health'] }`).
- [ ] **Step 2:** `TZ=America/Sao_Paulo CI=1 npx jest src/features/connect` → FAIL (module missing).
- [ ] **Step 3: Implement.** One `useQuery({ queryKey: MANAGE_KEY, retry: false })`: `getAccess()`,
  then on iOS `granted` the six `getHistoryCount(row.reads[0])` in parallel, each caught to
  `NO DATA YET`. Not granted and not stopped → `dismissTo('/activity')` in an effect, `loading`
  meanwhile. Sync time read at render (`'use no memo'`, one line):
  `max(findAll({ queryKey: HEALTH_WEEK_KEY }).map(q => q.state.dataUpdatedAt).filter(t => t > 0))`.
  Pending flags, error lines and in-flight refs are hook state; `requestPastData` result is written
  into the query (`setQueryData`) so the row follows `pastData`. `disconnect` and resume capture
  the `QueryClient` and reset `['health']` in `finally` outside any mounted check; only `setState`
  is guarded. `AppState` `active` → `refetchQueries({ queryKey: ['health'] })`.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(connect): manage state (u11 AC 2-6, 10-14)`.

### Task 3: Manage screen, sheet, route

**Files:**
- Create: `src/app/manage.tsx` (returns `<ManageScreen />`)
- Create: `src/features/connect/components/manage-screen.tsx` (`ManageScreen`, `DisconnectSheet`)
- Test: `manage-screen.test.tsx`; `src/features/connect/components/__tests__/launch-router.test.tsx`

**Interfaces:**
- Consumes: `useManage`, `MessageBlock` from `@/shared/ui/load-states`.
- Produces: `ManageScreen(): ReactElement`;
  `DisconnectSheet(props: { os: ManageOs; visible: boolean; onConfirm(): Promise<void>; onClose(): void })`.

- [ ] **Step 1: Failing tests** (`expo-router` mock adds `back`, `canGoBack`, `dismissTo`):
  - AC 7: settings rejection with a plain `Error` → `"Couldn't open Health Connect. Try again."`.
  - AC 8: sheet title and three lines per the artboard; `queryByText('Also delete activity Volo imported')`
    null; Cancel and `Modal` `onRequestClose` close it; `disconnect` not called.
  - AC 9: `deferred` disconnect: confirm twice → one call; Cancel and `onRequestClose` ignored while
    pending; resolve → `'Volo no longer reads your activity'`; reject → `DISCONNECT_FAILED` text,
    sheet open, `resetQueries` called with `{ queryKey: ['health'] }` in both cases; unmount before
    resolve → `resetQueries` still called, no act warning, no router call.
  - AC 10: both stopped bodies, exact strings from the spec.
  - AC 11: Android `'Reconnect Health Connect'` → `push('/connect')`.
  - AC 15: chevron label `'Back to Activity'`; `canGoBack` true → `back()`; false → `dismissTo('/activity')`.
  - AC 18: for each of connected, sheet open, stopped: `JSON.stringify(screen.toJSON())` has no `'™'`.
  - Real route (launch-router): mock `createHealthRepository` through a `mockRepo` variable;
    add `manage: Manage` to `routes`; ready fake, `initialUrl: '/manage'` → `'CONNECTED DATA'` visible;
    permission-denied fake → pathname `'/activity'`.
- [ ] **Step 2:** `TZ=America/Sao_Paulo CI=1 npx jest src/features/connect` → FAIL.
- [ ] **Step 3: Implement.** Switch on `state.status`; sheet visibility is screen state. Sheet:
  `Modal transparent animationType="fade"`; sizes and colours from the artboard's confirm block;
  while pending, `onRequestClose` and Cancel are no-ops and confirm is disabled. Error state uses
  `MessageBlock` with `READ_FAILED_COPY` text from the spec.
- [ ] **Step 4:** regenerate types (Global Constraints), then
  `TZ=America/Sao_Paulo CI=1 npx jest src/features/connect && npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(connect): Manage screen and disconnect sheet (u11 AC 7-11, 15, 18)`.

### Task 1: Source lines open Manage, shared sync age

**Files:**
- Modify: `src/shared/health-blocked/blocked-view.tsx` (add `syncAge`)
- Modify: `src/features/activity/components/activity-screen.tsx` (`openManage`, `sourceLine`)
- Test: `src/features/activity/components/__tests__/activity-screen.test.tsx:398-422`,
  `src/features/activity/components/__tests__/activity-data-states.test.tsx`

**Interfaces:**
- Produces: `syncAge(syncedAt: number, now: number): string` (`'JUST NOW'`, `'<m> MIN AGO'`,
  `'<h> H AGO'`; thresholds of today's `sourceLine`).

- [ ] **Step 1: Tests.** `jest.replaceProperty(Platform, 'OS', 'android')` in both files. AC 1:
  the synced line → `push('/manage')`; with `os="ios"` → `push({ pathname: '/manage', params: { platform: 'ios' } })`;
  in `activity-data-states.test.tsx` the partial, iOS no-data and read-error lines → the same
  target. Keep the `sourceLine` table; add `syncAge(1_000, 1_000 + 8 * 60_000)` → `'8 MIN AGO'`.
- [ ] **Step 2:** `TZ=America/Sao_Paulo CI=1 npx jest src/features/activity` → FAIL.
- [ ] **Step 3: Implement.** `sourceLine` builds on `syncAge`. `openManage` pushes `'/manage'`
  when `os === Platform.OS`, else with `params: { platform: os }`.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(activity): source lines open Manage (u11 AC 1)`.

### Task 4: Stopped entry and launch

**Files:**
- Modify: `src/shared/health-blocked/use-health-access.ts` (blocked state gains `stopped: boolean`)
- Modify: `src/shared/health-blocked/blocked-view.tsx` (`HealthGate`/`BlockedView` stopped branch)
- Modify: `src/features/connect/hooks/use-connect.ts` (`LaunchGate`)
- Test: `src/shared/health-blocked/__tests__/blocked-view.test.tsx`, `launch-router.test.tsx`

- [ ] **Step 1: Failing tests.** AC 16 on both platforms with the stopped fake: source text
  `'HEALTH CONNECT · DISCONNECTED ›'` / `'APPLE HEALTH · DISCONNECTED ›'` is a link → `push('/manage')`;
  Android primary `'Reconnect Health Connect'` → `push('/connect')`; iOS primary unchanged → `/connect`.
  Existing denied-view tests pass untouched. AC 17: stopped fake at launch on `/` → pathname stays `'/'`;
  existing permission-denied launch test still → `'/connect'`.
- [ ] **Step 2:** `TZ=America/Sao_Paulo CI=1 npx jest src/shared/health-blocked src/features/connect` → FAIL.
- [ ] **Step 3: Implement.** `stopped: data.status === 'denied' && data.stopped === true`.
  `LaunchGate` adds `&& !access.stopped`. `BlockedView` takes optional `stopped` and `onSource`.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `feat(health-blocked): way back to Manage when stopped (u11 AC 16-17)`.

### Task 5: Visual states

**Files:** `src/shared/visual/scenario.ts`, `.maestro/visual/manage-android.yaml`,
`.maestro/visual/manage-ios.yaml`, test `src/shared/visual/__tests__/scenario.test.ts`.

- [ ] **Step 1: Failing test:** `resolveScenario('manage-android', true)` →
  `{ route: '/activity', flags: { network: 'online' } }`; `'manage-ios'` → route
  `{ pathname: '/manage', params: { platform: 'ios' } }`, same flags.
- [ ] **Step 2:** `CI=1 npx jest src/shared/visual` → FAIL.
- [ ] **Step 3: Implement** entries; flows in `activity.yaml`'s shape. Android: wait `"SESSIONS"`,
  `tapOn: "HEALTH CONNECT · SYNCED.*"`, wait `"CONNECTED DATA"` then `"VO₂ max"`. iOS: wait
  `"Apple Health"` then `"NO DATA YET"`. Both end `waitForAnimationToEnd`.
- [ ] **Step 4:** same command → PASS.
- [ ] **Step 5: Commit** `test(visual): manage states (u11)`.

### Task 6: Gates and visual loop

- [ ] Regenerate types, then the spec's `verify:` → exit 0.
- [ ] `npx expo lint`, `CI=1 npx jest` (all), `npx expo export ...` → green; delete `.cache/export`.
- [ ] `git diff --stat <BASE>...HEAD -- app.json` → empty.
- [ ] `! grep -n "™" src/features/connect/components/manage-screen.tsx src/features/connect/hooks/use-manage.ts` → exit 0.
- [ ] `bash scripts/visual/render.sh manage-android manage-ios activity activity-denied`; compare
  every Visual scope row (adw-build §3.2a), open only non-pass rows, fix, at most 3 rounds; re-run
  the gates if a file changed.
