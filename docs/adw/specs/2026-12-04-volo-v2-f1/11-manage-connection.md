```yaml
unit: u11
intent: volo-v2-f1
depth: D3
packaging: chain A / sub-PR 11
after: [u10]
verify: bash -c 'f=src/features/connect/components/__tests__/manage-screen.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; TZ=America/Sao_Paulo CI=1 npx jest src/features/connect src/features/activity src/shared/health src/shared/health-blocked src/shared/visual && ! grep -rn "console\." src/features/connect src/features/activity src/shared/health-blocked --exclude-dir=__tests__ && npx tsc --noEmit'
merge: hold
```

**Q9 — wording the design does not give (Android stopped text and the two error lines):** use this spec's wording (decided).

# u11: Manage connection

Designs (CHANGES.md B6): `ConnectManage.png`, `ConnectIOSManage.png` under
`/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/`. The confirm sheet and the
stopped view have no PNG: `ConnectManage.dc.html` (`start=confirm|off`) is their truth.
`verify` adds `TZ`, `src/shared/health-blocked` and the no-log grep to the row's command.

## Owner answers

- **Q1:** Volo asks for resting heart rate; it is one of the six rows. No derived fallback.
- **Q3:** Android Disconnect revokes Health Connect grants and sets the saved "stopped" flag; iOS
  sets the flag only. Reconnect means granting again; revocation fully applies after an app restart.
- **Q4:** no "Also delete activity Volo imported" switch. Volo saves no imported activity.
- Brief: Manage is reached from the Activity source line; there is no Settings screen.

## Problem

Every Activity source line opens the Connect intro (one `openManage` handler in
`activity-screen.tsx` after u10; today `router.push('/connect')` at `:78`). A connected user
cannot see which types Volo reads, allow past data later, or stop Volo reading.

## Design

**Chosen.** A stack route `/manage`: one `ManageScreen` (with its confirm sheet, same file) in
`features/connect`, driven by `useManage()`, one union state (D3):
`loading | error | connected | stopped`. The sheet is an RN `Modal` (transparent, fade): Android
back closes it via `onRequestClose`, and it scopes focus. A confirmed disconnect switches the same
screen to the stopped view. A stopped Android user reaches Manage from the blocked Activity view.

**Rejected.**
1. Sheet as its own route (`transparentModal`): one more route file and a param hand-off; the
   stopped view must come back to `/manage` anyway.
2. Absolute overlay inside the screen (as the artboard draws it): no back-button close, no focus scope.
3. Reuse the Connect intro (v2): it asks again instead of showing state; and a stopped user
   regranting in Health Connect settings stays stopped (only `requestAccess` clears it, u7 AC 7).
4. Sync age as a route param: stale, and a direct open has none. The query cache is read instead.
5. Sheet in its own file: a ninth production file (see Files).

**Calls made here (owner can reopen).**
- Stopped bodies drop the artboard's "Activity Volo already imported stays in your past charts"
  (false under Q4). Android body says access was given up (Q3). Exact text in AC 10.
- HISTORY shows only while `pastData` is `offered`; once requested it hides (u7 cannot see the
  outcome; the artboard draws no "allowed" state).
- After a disconnect the app does not open Connect at launch.
- `/manage` without access and not stopped returns to Activity.
- `_layout.tsx` needs no `Stack.Screen`: `screenOptions` already hides the header.

## Dependencies (07-health-seam.md is binding; producers' merged names win)

- **u7:** `getAccess()` → `granted { types, pastData }` or `denied { stopped?: true }`;
  `requestPastData()`; `disconnect()` (saves the flag first, rejects `Error(DISCONNECT_FAILED)`,
  flag may stay saved); `requestAccess()` clears stopped on `granted`; `getHistoryCount(type: CountType)`
  incl. `restingHeartRate`; `getLastDataDate()`; `openSettings()`. No other flag access.
- **u8:** `CONNECT_TYPES` in `features/connect/hooks/use-connect.ts`: `{ id, label, use, reads }`.
- **u10:** the single `openManage` handler (synced, partial, iOS no-data and read-error lines) and
  `ActivityScreen`'s dev `platform=ios` default. **u1:** `formatDayMonth` → `Nov 26`.

## Change

- Files (8): `app/manage.tsx`, `features/connect/components/manage-screen.tsx`,
  `features/connect/hooks/{use-manage,use-connect}.ts`, `features/activity/components/activity-screen.tsx`,
  `shared/health-blocked/{blocked-view.tsx,use-health-access.ts}`, `shared/visual/scenario.ts`.
- Platform: `Platform.OS`, or `ios` when `__DEV__` and the `platform` param is `ios`.
- Rows: `CONNECT_TYPES` order. Android: `ALLOWED` (green) when every `reads` entry is in
  `types`, else `OFF` (muted); head `VOLO READS · <n> OF 6 TYPES · READ ONLY`. iOS:
  `getHistoryCount(reads[0])` (no `since`): `ok` → `DATA SEEN` (green); `empty`,
  `permissionDenied` or a rejection of that one read → `NO DATA YET` (muted); head
  `VOLO ASKS FOR · 6 TYPES · READ ONLY`.
- Status: `CONNECTED · SYNCED <age>` from the newest `dataUpdatedAt > 0` of `HEALTH_WEEK_KEY`
  queries, `CONNECTED` when none; `syncAge(syncedAt, now)` moves beside `sourceName` in
  `blocked-view.tsx`, shared with Activity.
- Header: 44x44 chevron labelled "Back to Activity", `CONNECTED DATA`. Back: `router.back()`
  when it can, else `router.dismissTo('/activity')`.
- Other copy, colours and sizes: `ConnectManage.dc.html` verbatim, minus ™ (A3) and the delete switch.
- Blocked Activity when stopped: source text `{HEALTH CONNECT|APPLE HEALTH} · DISCONNECTED ›` is
  a link to `/manage`; Android primary reads "Reconnect Health Connect" and opens `/connect`; iOS
  primary keeps "Connect Apple Health" → `/connect`. `useHealthAccess` blocked state gains `stopped`.
- Visual: `manage-android` (route `/activity`, the flow taps the source line), `manage-ios`
  (route `/manage`, `platform: 'ios'`), one `.maestro/visual/` flow each.

## Acceptance criteria

- AC 1: Each of the four Activity source lines opens `/manage` (with `platform` only when the
  screen's `os` differs from `Platform.OS`); none opens `/connect`.
- AC 2: Android, all granted: six rows in `CONNECT_TYPES` order with use lines, six `ALLOWED`, `6 OF 6`.
- AC 3: Android, `workouts` missing from `types` → Workouts `OFF`, head `5 OF 6`.
- AC 4: iOS: fake VO₂ max `NO DATA YET`, others (incl. Resting heart rate) `DATA SEEN`; one
  rejected count shows `NO DATA YET` for that row only; iOS note, "Open Health settings", no HISTORY.
- AC 5: Week query updated 8 min ago → `CONNECTED · SYNCED 8 MIN AGO`; only a pending or errored
  week query (`dataUpdatedAt` 0) or none → `CONNECTED`.
- AC 6: `pastData` `offered` → HISTORY row; "Allow" calls `requestPastData` once, disabled while
  pending; resolved → the row follows the returned `pastData` (hides once `requested`); rejection
  keeps the row, shows the `HealthSourceError` message or "Couldn't ask for past data. Try again.",
  and the next press retries. `notOffered` or `requested` → no HISTORY.
- AC 7: Settings button calls `openSettings`; rejection → the safe message or
  "Couldn't open <source>. Try again." under it; the screen stays.
- AC 8: "Disconnect"/"Stop reading" opens the sheet: the artboard title, lines 01–03, no delete
  switch. Cancel and Android back close it and call nothing.
- AC 9: Confirm calls `disconnect` once; while pending, confirm, Cancel and Android back do
  nothing. Success → stopped view. Rejection → sheet stays with `DISCONNECT_FAILED`; confirm
  retries. Both outcomes reset `['health']`, even if Manage has unmounted (no state update then).
- AC 10: Stopped view: status `DISCONNECTED · LAST DATA NOV 26` (amber) for `getLastDataDate()`
  `'2026-11-26'`, `DISCONNECTED` for `null`; "Volo no longer reads your activity"; body Android
  "Volo gave up its access in Health Connect. Nothing new is read until you reconnect and allow it
  again." / iOS "Nothing new is read until you turn it back on. Your iPhone permissions stay as
  they are, so turning it back on needs no setup." plus the artboard's Settings path line;
  WHAT STILL WORKS "VOLO Scores, VOLO Age and lab results" / "Weekly plan paused · you can log
  sessions by hand" (no action); "Back to Activity".
- AC 11: Android "Reconnect Health Connect" → `router.push('/connect')`. iOS "Start reading again"
  calls `requestAccess()`, disabled while pending: `granted` → reset `['health']`, connected view;
  any other result or a rejection → stopped view stays with "Couldn't start reading. Try again."
- AC 12: `/manage` with `denied { stopped: true }` → stopped view; with `denied`, `notInstalled`,
  `updateRequired` or `unsupported` → `router.dismissTo('/activity')`.
- AC 13: `getAccess` rejects → the shared "Something went wrong while reading your data. Nothing
  was changed. Try again." block; Try again reads again; nothing navigates, nothing crashes.
- AC 14: The app returning to `active` on Manage refetches `['health']` queries.
- AC 15: Back chevron and "Back to Activity" use `back()` or `dismissTo('/activity')` as above.
- AC 16: Stopped blocked Activity: `· DISCONNECTED ›` link → `/manage`; Android primary
  "Reconnect Health Connect" → `/connect`. Non-stopped denied view unchanged.
- AC 17: Stopped at launch on Today → no redirect to `/connect`; not stopped → v2 behaviour.
- AC 18: No ™ in the connected, sheet or stopped views; no `console.` in changed product files.

## Visual scope

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | manage-android | 0,0,780,270 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectManage.png | baseline | Back chevron and CONNECTED DATA, the title Health Connect and a green CONNECTED status line |
| V2 | manage-android | 0,290,780,950 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectManage.png | baseline | VOLO READS 6 OF 6 TYPES head over six rows each ending in green ALLOWED |
| V3 | manage-android | 0,1240,780,220 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectManage.png | baseline | The grey note and the outlined Change data types in Health Connect button |
| V4 | manage-android | 0,1490,780,198 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectManage.png | baseline | HISTORY with Past data, its 30-day line and a violet Allow |
| V5 | manage-ios | 0,0,780,270 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSManage.png | baseline | The title Apple Health and a green CONNECTED status line (no sync age on a direct open) |
| V6 | manage-ios | 0,290,780,950 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSManage.png | baseline | VOLO ASKS FOR head, five rows DATA SEEN and VO2 max NO DATA YET in grey |
| V7 | manage-ios | 0,1240,780,260 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSManage.png | baseline | The iPhone note in three lines and the Open Health settings button |
| V8 | manage-ios | 0,1540,780,148 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSManage.png | baseline | The top of the red-edged Stop reading Apple Health card |
| G1 | activity | 0,40,780,150 | base | baseline | The Activity title and the green sync line look as before |
| G2 | activity-denied | 0,0,780,1688 | base | baseline | The access-off view is unchanged when Volo was not disconnected |

Crops are measured on the design PNGs (row content bounds). `manage-android` reaches Manage by
tapping the source line, so V1 shows a real sync age. The sheet, the stopped view and the stopped
blocked Activity have no design image: tests cover them; the owner checks them on the phones.
