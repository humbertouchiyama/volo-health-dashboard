---
unit: u4
intent: volo-v3-fixes
depth: D2
packaging: chain A / sub-PR 4
after: []
verify: CI=1 npx jest src/features/connect && npx tsc --noEmit
merge: hold
---

# Connect: honest import text, recheck on return from Declined, lifecycle tests

Approved owner questions: none.

Paths are under `src/features/connect/` unless they start with `src/` or `docs/`. `T/` is `components/__tests__/`. Base: `origin/main` `6a5ba94`.

## Problem

- **M3.** The iOS importing screen says "anything left continues next time you open the app". Nothing does.
- **L3.** Android Declined ignores access turned on in Health Connect settings. The user returns to "NOT CONNECTED", and "Continue without it" skips the import.
- **M7.** Connect, Done and Manage lifecycle rules have no test that fails when they break.
- **L5 (connect part).** Four assertions cannot fail for what they name, and the Manage `AppState` listener removal is unasserted.

## Root cause and evidence

- M3: `components/importing-screen.tsx:32` holds the sentence. `useImport` (`hooks/use-connect.ts:165-213`) only counts records, saves nothing, and nothing routes back to `/importing` at launch. `T/connect-flow.test.tsx:409` pins the sentence. `docs/adw/specs/2026-12-04-volo-v2-f1/08-connect-choose-declined.md` AC 12 asked for it; this spec replaces that body text only.
- L3: `useConnect` (`hooks/use-connect.ts:60-127`) reads access only through `requestAccess`. No `AppState` listener exists for the `declined` step; `useHealthAccess` and `useManage` have their own, and neither is mounted there.
- M7 and L5: coverage exists, assertions do not. Each gap is named by a mutation in the table below.
- Probed in a scratch copy of `6a5ba94`: with the new tests and no production change, exactly nine fail (AC 1; AC 2; the three AC 3 rows; the four AC 5 answers). With the change below, connect tests (179), `tsc` and `expo lint` pass, and each mutation marked red below turned its test red.
- `AppState.addEventListener('change', …)` returns a subscription with `remove()`, as `use-manage.ts:107-112` uses it. [AppState docs](https://reactnative.dev/docs/appstate) (0.88): on Android, another activity counts as `background`. A real return from Health Connect settings is not verified on a device.

## The change

1. **M3.** The iOS body becomes `This runs on your iPhone. Keep Volo open to finish faster.` Android body and both button labels stay. No resume is built.
2. **L3.** In `useConnect`, Android and step `declined` only: on return to `active`, read access. If granted, reset `['health']` and replace with `/importing` through the existing `exit` guard. A read that answers after the step changed still resets but never navigates. Denied or rejected: stay, show nothing new. Insert before `const toggle`, and add `AppState` to the `react-native` import:

```ts
  // Access may be turned on in Health Connect while Declined is up.
  const watching = os === 'android' && step === 'declined';
  useEffect(() => {
    if (!watching) return;
    let current = true;
    const recheck = async () => {
      const access = await repository.getAccess().catch(() => null);
      if (access?.status !== 'granted') return;
      void queryClient.resetQueries({ queryKey: ['health'] });
      if (current) exit(() => router.replace('/importing'));
    };
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void recheck();
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, [watching, repository, queryClient, exit]);
```

3. **M7, L5.** Tests only.

Known limit, unchanged by design: after "Disconnect" in Volo, `HealthConnectSource.getAccess` keeps answering `denied` (`stopped`) until a permission sheet grants, so the recheck stays on Declined; "Try again" recovers.

## Not changed

- **L4 (Android Back on Connect may close the app): not changed.** It is unverified, it needs a device check, and this run has no device or emulator. No `BackHandler` is added. Say so in the PR body.
- L2, M8 (including splitting `use-connect.ts`), L6, L7, the journey flow. The Today and Activity parts of L5 belong to other units.
- No `src/shared/**`, `app.json`, `package.json`, `.claude/**` or `docs/architecture.md` change. Do not weaken or delete an existing test.

## Cannot be pinned (report in the PR, do not fake)

Under React 19 a `setState` after unmount is silent, so these after-close guards have no observable effect. Removing them left every connect test, new ones included, green:

- `components/manage-screen.tsx:221` and `:223` (`DisconnectSheet`, `setFailed` and `setPending`).
- `hooks/use-manage.ts:144`, `:177`, `:179`, `:189` (`useManage` late `setResume`, `setPast`, `setSettingsError`). The probe removed `:144` and `:177`; the other two only set state too.

The third sheet guard (`:218`, `onClose`) is observable and is pinned by AC 12. The existing test at `T/manage-screen.test.tsx:369` stays as it is.

## Acceptance criteria

Behaviour (each fails before the fix):

- **AC 1** On iOS (`?platform=ios`) the importing body is exactly `This runs on your iPhone. Keep Volo open to finish faster.`
- **AC 2** Android Declined, return to `active` with access granted: `['health']` is reset and `router.replace('/importing')` is the only navigation, also after a second `active`.
- **AC 3** Android Declined, return with access denied, with a rejected read, or with Disconnect still in force (`{ status: 'denied', stopped: true }`, `src/shared/health/health-connect-source.ts:89-90`): one `getAccess` call, still "NOT CONNECTED", no reset, no navigation.

Guard of the new behaviour (passes before the fix; pinned by mutation):

- **AC 4** `background` reads nothing. iOS Declined, intro and choose never read on `active`.

Late answers of the new behaviour (each fails before the fix):

- **AC 5** A granted answer arriving after "Try again", "Continue without it", "Not now" or unmount still resets `['health']` and never reaches `/importing`; after unmount no `AppState` listener from the screen remains.

Test strengthening:

- **AC 6** A connect answer after "Not now" or after unmount still resets `['health']`.
- **AC 7** Reads that finish after the user left the import still reset `['health']`.
- **AC 8** A failed access re-read keeps Done on screen with no navigation.
- **AC 9** A `['health']` reset keeps Manage's connected view while the re-read is pending.
- **AC 10** A new settings press drops the last settings error; "Cancel" drops the disconnect error.
- **AC 11** A rejected iOS "Start reading again" still resets `['health']`.
- **AC 12** A disconnect answer after `DisconnectSheet` unmounted never calls `onClose`.
- **AC 13** The stopped view's "Weekly plan paused · you can log sessions by hand" line is not pressable.
- **AC 14** A granted answer after the Connect screen unmounted never navigates (replaces the `denied` answer, which never navigates anyway).
- **AC 15** The real-router connect journey ends on an Activity tab that shows `STEPS TODAY`.
- **AC 16** Unmounting Manage removes its `AppState` listener.

## Mutations: apply temporarily, see red, restore

| ID | File | Temporary mutation | Test that must turn red |
|---|---|---|---|
| X6 | `hooks/use-connect.ts` `request` | move `resetQueries` (`:98`) below `if (hasLeft()) return;` | connect-flow "an answer after Not now never navigates", "an answer after unmount never navigates" |
| X7 | `hooks/use-connect.ts` `useImport` | move `resetQueries` (`:177`) inside the `exit(() => …)` callback | connect-flow "%s leaves at once and late reads never navigate" (both rows) |
| X8 | `hooks/use-connect.ts:266` | `blocked = check.isError \|\| (check.data !== undefined && check.data.status !== 'granted')` | done-screen "a failed re-read keeps Done" |
| X9 | `hooks/use-manage.ts:89` | `const data = query.data;` | manage "a reset keeps the connected view while it reads again" |
| X10a | `hooks/use-manage.ts:185` | delete `setSettingsError(null);` in `open` | manage "a new settings press drops the last error" |
| X10b | `components/manage-screen.tsx:207` | delete `setFailed(false);` in `close` | manage "Cancel drops the disconnect error" |
| X11 | `hooks/use-manage.ts` `run` | move `resetQueries` from `finally` into `try`, after the `requestAccess` line | manage "AC 11 iOS a rejection keeps the stopped view with its line" |
| X12 | `components/manage-screen.tsx:218` | `onClose();` without `if (mounted.current)` | manage "an answer after the sheet unmounted never calls onClose" |
| X13 | `components/manage-screen.tsx:275` | wrap that `Text` in `<Pressable onPress={goBack}>` (with and without `accessibilityRole="button"`) | manage "AC 10 AC 11 Android body, what still works, and Reconnect opens Connect" |
| X14 | `hooks/use-connect.ts` `useExit` | make the effect cleanup `return () => {};` | connect-flow "an answer after unmount never navigates" |
| X15 | `src/shared/health-blocked/blocked-view.tsx` `HealthGate` | `case 'granted': return <View />;` | launch-router "AC 2 AC 7 AC 11 from the blocked tab on iOS…" |
| X16 | `hooks/use-manage.ts:112` | delete `return () => subscription.remove();` | manage "unmounting Manage removes its AppState listener" |
| X4a | new effect | drop the `step` test from `watching` | declined "iOS and the earlier steps do not listen" |
| X4b | new effect | drop the `os` test from `watching` | same |
| X4c | new effect | call `void recheck()` for every state | declined "background reads nothing" |
| X5a | new effect | `exit(…)` without `if (current)` | declined "an answer after Try again never reaches importing" |
| X5b | new effect | cleanup without `subscription.remove()` | declined "an answer after unmount never navigates" |
| X5c | new effect | `router.replace` called directly instead of through `exit` | declined "an answer after Continue without it…", "…after Not now…" |
| X5d | new effect | move `resetQueries` below the current check: `if (!current) return;` before it | declined "an answer after Try again never reaches importing", "an answer after unmount never navigates" |
| X5e | new effect | move `resetQueries` inside the `exit(() => …)` callback, after the current check | all three "an answer after %s never reaches importing" rows and "an answer after unmount never navigates" |

## Implementation

Run from the unit's worktree root, after `npm ci`. Never `git stash`. Comments are one line.

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | `T/connect-flow.test.tsx` | In "AC 12 iOS importing copy" expect the AC 1 sentence. | `CI=1 npx jest src/features/connect/components/__tests__/connect-flow.test.tsx` fails on that test only |
| 2 | `components/importing-screen.tsx` | Change item 1. | same command passes |
| 3 | `T/declined.test.tsx` | Spy `AppState.addEventListener` into an `appStateHandlers` set (copy `T/manage-screen.test.tsx:30,37-41,46,99`), clear it in `afterEach`. Add `describe('L3 returning to Declined')`, repo = `requestAccess` denied plus the case's `getAccess`, reached with `decline()`: "granted resets health and goes to importing once" (`reset.mockClear()`, `active` twice; AC 2); `test.each` "%s stays on Declined" for `denied`, `a failed read`, `stopped by Disconnect` (`async () => ({ status: 'denied' as const, stopped: true as const })`) (AC 3); "background reads nothing"; `test.each` "an answer after %s never reaches importing" for `Try again` (0 navigations), `Continue without it` (1), `Not now` (1), with a `deferred` `getAccess`; "an answer after unmount never navigates" (also `appStateHandlers.size` 0); in those four, `reset.mockClear()` after the press or unmount and, once resolved, assert `reset` called with `{ queryKey: ['health'] }` (AC 5); "iOS and the earlier steps do not listen" (`mount` on intro, emit, press "Continue with Health Connect", emit, unmount; then `platform: 'ios'`, `decline(…, 'Apple Health')`, emit; `getAccess` never called). | `CI=1 npx jest src/features/connect/components/__tests__/declined.test.tsx`: "granted…", the three "stays on Declined" rows and the four "an answer after…" tests fail, the other two pass |
| 4 | `hooks/use-connect.ts` | Change item 2. | same command passes |
| 5 | | Commit steps 1 to 4. | `git add src/features/connect && git commit -m "fix(connect): honest iOS import text, recheck access on return to Declined"` (plus the attribution lines the session gives) |
| 6 | `T/connect-flow.test.tsx` | Take `reset` from `mount` in "an answer after Not now never navigates", "an answer after unmount never navigates" and "%s leaves at once…"; assert `reset` called with `{ queryKey: ['health'] }`. In the unmount test resolve `{ status: 'granted', types: ['steps'], pastData: 'offered' }` instead of `denied`. | `CI=1 npx jest src/features/connect/components/__tests__/connect-flow.test.tsx` passes |
| 7 | `T/done-screen.test.tsx` | Add "a failed re-read keeps Done": `getAccess` jest.fn returning `granted('offered')`; after mount make it reject; `act(() => client.refetchQueries({ queryKey: ['health', 'doneAccess'] }))`, `flush()`; assert that query's status is `error`, "STEP 4 OF 4 · CONNECTED" on screen, `navigations()` 0. | `CI=1 npx jest src/features/connect/components/__tests__/done-screen.test.tsx` passes |
| 8 | `T/manage-screen.test.tsx` | Add "a reset keeps the connected view while it reads again": after mount make `getAccess` never settle, `act` a `void client.resetQueries({ queryKey: ['health'] })`, `flush()`, expect "VOLO READS · 6 OF 6 TYPES · READ ONLY". Add "a new settings press drops the last error": `openSettings` rejects once then resolves; press, see "Couldn't open Health Connect. Try again.", press, line gone. Add "Cancel drops the disconnect error": rejecting `disconnect`; Disconnect, confirm, see `DISCONNECT_FAILED`, Cancel, Disconnect; absent. In "AC 11 iOS %s keeps the stopped view…" assert `reset` called with `['health']`. | `CI=1 npx jest src/features/connect/components/__tests__/manage-screen.test.tsx` passes |
| 9 | `T/manage-screen.test.tsx` | At `:409` replace the `toHaveProp('onPress')` line with: `fireEvent.press` on that text, `navigations()` 0, and no `button` or `link` role matching `/Weekly plan paused/`. Add "an answer after the sheet unmounted never calls onClose": import `DisconnectSheet`, `render` it (`os="android" visible`, deferred `onConfirm`, `onClose` jest.fn), `pressInSheet('Disconnect')`, unmount, resolve; `onClose` not called. Add "unmounting Manage removes its AppState listener": after `mount()` `appStateHandlers.size` > 0, after `view.unmount()` 0. | same command passes |
| 10 | `T/launch-router.test.tsx` | After the final `queryByText('WHAT STILL WORKS')` line (`:117`) add `expect(screen.getByText('STEPS TODAY')).toBeOnTheScreen();`. Touch nothing about Today. | `CI=1 npx jest src/features/connect/components/__tests__/launch-router.test.tsx` passes |
| 11 | production files in the mutation table | For each row: apply the one mutation, run the named test file, confirm the named test is red, then `git checkout -- <that production file>`. Record ID and red test names for the PR body, with the "Cannot be pinned" and L4 notes. | `git status --short` shows only `T/` changes afterwards |
| 12 | | Commit and run all gates. | `git add src/features/connect && git commit -m "test(connect): pin lifecycle rules"`; then `CI=1 npx jest src/features/connect && npx tsc --noEmit && npx expo lint && CI=1 npx jest`, and `npx expo export --platform android --output-dir "$PWD/.cache/export"`; delete `.cache/export` |

Declared skip: no device or emulator. The new iOS sentence is not rendered, and the return from real Health Connect settings is not exercised.
