# u8 Connect: Choose data, Declined, v3 copy — Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** Turn `/connect` into intro → Choose data → (system sheet) → `/importing` or Declined, with the v3 intro, rings and iOS importing copy.

**Architecture:** One route, three steps held in `useConnect` state. `ConnectScreen` owns the header and picks the body; `ChooseDataScreen` and `DeclinedScreen` are presentational and get everything from the hook. The type list `CONNECT_TYPES` lives in `use-connect.ts` so u11 Manage can reuse it.

**Tech Stack:** Expo SDK 58, React Native 0.88, Expo Router, TanStack Query, jest-expo + Testing Library, Maestro visual flows.

**Spec:** `docs/adw/specs/2026-12-04-volo-v2-f1/08-connect-choose-declined.md` (read its Design table and ACs first; copy strings are verbatim there).

## Global Constraints

- Production files, exactly 8: `src/features/connect/hooks/use-connect.ts`, `src/features/connect/components/{connect-screen,choose-data-screen,declined-screen,importing-screen,intro-rings,step-header}.tsx`, `src/shared/visual/scenario.ts`. A 9th file is a stop-and-report, not a fix.
- u7 (07-health-seam): `requestAccess(types?: readonly HealthDataType[])`, `restingHeartRate`, seven-entry `HEALTH_DATA_TYPES`; u7's merged names win.
- Colors from `useColors()`: button fill `accentLight` (u2 makes it `#6A5AE0`), track off `lineStrong`, label `NOT CONNECTED` `warn`, text link `accent`. Sizes from `Connect.dc.html`.
- Comment rule: one terse line + spec ref. No `console.*`, no storage on the connect path (spec AC 15).
- Dev overrides (`?platform=ios`, `?step=…`) only when `__DEV__`.
- Do not touch `src/app/connect.tsx` or `src/app/importing.tsx`.

## Review Focus

1. Android: user switches every type off → Continue disabled, no `requestAccess([])` call. (Task 1 test `no type on disables continue`.)
2. User taps Continue twice fast → one request. (Task 1 test `one request while pending`.)
3. Sheet answer arrives after "Not now" → no navigation, no step change (v2 `useExit`). (Task 2 test `late answer after Not now does nothing`.)
4. "Open settings" rejects (HC missing) → no crash, no `MARKER`, stays on Declined. (Task 2 test `settings rejection is swallowed`.)
5. Try again after Declined keeps the switches and requests again. (Task 2 tests `try again keeps selection`, `AC 8 retry reaches importing`.)

---

### Task 1: Steps, type list and Choose data

**Files:**
- Modify: `src/features/connect/hooks/use-connect.ts`, `src/features/connect/components/connect-screen.tsx`, `src/features/connect/components/step-header.tsx`
- Create: `src/features/connect/components/choose-data-screen.tsx`
- Test: create `src/features/connect/components/__tests__/choose-data.test.tsx`; modify `src/features/connect/components/__tests__/connect-flow.test.tsx`, `src/features/connect/components/__tests__/launch-router.test.tsx`

**Interfaces:**
- Produces:
  ```ts
  export type ConnectTypeId = 'steps' | 'workouts' | 'heartRate' | 'restingHeartRate' | 'sleep' | 'vo2Max';
  export type ConnectType = { id: ConnectTypeId; label: string; use: string; reads: HealthDataType[] };
  export const CONNECT_TYPES: ConnectType[]; // spec "The change" order and strings; workouts reads ['workouts','distance']
  export type ConnectStep = 'intro' | 'choose' | 'declined';
  export type ConnectPhase = 'idle' | 'requesting';
  // useExit now returns { exit(navigate): void; hasLeft(): boolean } — hasLeft never consumes.
  export function useConnect(): {
    os: string; step: ConnectStep; phase: ConnectPhase; selected: ReadonlySet<ConnectTypeId>;
    choose(): void; toggle(id: ConnectTypeId): void; connect(): void; retry(): void;
    openSettings(): void; continueWithout(): void; skip(): void;
  };
  ```
- `StepHeader({ step: 1 | 2 | 3, onSkip })`.
- `ChooseDataScreen({ os, selected, phase, onToggle, onContinue })` (body only; header stays in `ConnectScreen`).

- [ ] **Step 0: Guard capture** — before any code edit, render `connect-import connect-android` at `<BASE>` and copy them as profile §23 Guard capture says.

- [ ] **Step 1: Update connect-flow.test.tsx and launch-router.test.tsx for the new intro**

launch-router.test.tsx: the iOS connect test presses `Continue with Apple Health` then `Continue to Apple Health`. connect-flow.test.tsx: replace the old headline and `Connect {source}` presses. Tests that drove the sheet now press `Continue with Health Connect` then `Continue to Health Connect`. Delete the test that expected `Couldn't open Health Connect. Try again.` (moves to Task 2 as a Declined case). In the status `test.each`, drop `denied` (now Declined, Task 2); keep `notInstalled`, `updateRequired`, `unsupported` → `dismissTo('/activity')`. Add:
```ts
test('AC 1 intro copy and Continue opens Choose without a request', async () => {
  const requestAccess = jest.fn();
  await mount(<ConnectRoute />, repo({ requestAccess }));
  expect(screen.getByText("Your blood shows where you stand. Your days show where you're heading.")).toBeOnTheScreen();
  expect(screen.getByText('01')).toBeOnTheScreen();
  await press('Continue with Health Connect');
  expect(screen.getByText('What Volo will read')).toBeOnTheScreen();
  expect(requestAccess).not.toHaveBeenCalled();
});
```
Plus `AC 11 Not now on Choose goes to /activity with no request` (`router.dismissTo` called with `'/activity'`), and `AC 13 __DEV__ false ignores platform=ios`: `global.__DEV__ = false` (restored in `finally`), params `{ platform: 'ios' }` → `Continue with Health Connect`.

- [ ] **Step 2: Write choose-data.test.tsx** (copy the mocks and `mount` harness of connect-flow.test.tsx)

- `AC 2 six switches on, footer 6 OF 6`: `getAllByRole('switch')` length 6, each `checked: true`; labels in order `Steps, Workouts, Heart rate, Resting heart rate, Sleep, VO₂ max`; each of the six use lines from spec "The change"; the body string of spec AC 2; `6 OF 6 TYPES · READ ONLY`.
- `AC 4 all on asks for every type`: press `Continue to Health Connect` → `requestAccess` called once with exactly `[...HEALTH_DATA_TYPES]`.
- `AC 2 toggling updates footer`: press switch `Sleep` → `5 OF 6 TYPES · READ ONLY`, that switch `checked: false`.
- `no type on disables continue`: turn all six off → `0 OF 6 TYPES · READ ONLY`, button `Continue to Health Connect` disabled; pressing it leaves `requestAccess` uncalled.
- `AC 4 requests only the switched-on reads`: Workouts and Sleep off → `requestAccess` called once with `['steps','heartRate', <u7 resting type>, 'vo2Max']` in `HEALTH_DATA_TYPES` order (build the expectation by filtering `HEALTH_DATA_TYPES`, so it follows u7's order).
- `one request while pending`: deferred `requestAccess`; press twice → one call, button disabled.
- `AC 3 iOS list has no switches`: `useLocalSearchParams` → `{ platform: 'ios' }`; `What Volo will ask for`, the iOS body string of spec AC 3, the six use lines, no `switch` role, `6 TYPES · READ ONLY · YOU CHOOSE ON THE NEXT SCREEN`, `Continue to Apple Health` → `requestAccess` with every type.
- `AC 5 granted replaces with /importing`; `AC 5 notInstalled goes to /activity` (keep the v2 cases, re-routed through Choose).
- `AC 13 ?step=choose opens Choose in dev, intro when __DEV__ is false` (`global.__DEV__ = false` restored in `finally`); `?step=bogus` opens the intro.
- `AC 11 header lights two dashes on Choose`: `getByRole('image', { name: 'Step 2 of 4' })`.

- [ ] **Step 3: Run them to see them fail**

Run: `CI=1 npx jest src/features/connect`
Expected: FAIL (old copy, no Choose).

- [ ] **Step 4: Implement**

- `use-connect.ts`: `step` from `useState<ConnectStep>(initialStep)`, where `initialStep` reads `params.step` only when `__DEV__` and it is `'choose'` or `'declined'`. `selected` starts as all six ids; `toggle` flips one. `connect()`: guard with the existing `requesting` ref; Android `types = HEALTH_DATA_TYPES.filter(t => CONNECT_TYPES.some(c => selected.has(c.id) && c.reads.includes(t)))`, return early if empty; iOS passes `[...HEALTH_DATA_TYPES]`. Outcome per spec AC 5/6 (declined branch built in Task 2; here route `denied` and rejection to `setStep('declined')` already, Task 2 tests pin it). After an outcome, set `phase` back to `'idle'` and release the ref. Navigation keeps `exit(...)`.
- `step-header.tsx`: widen the prop type to `1 | 2 | 3`.
- `connect-screen.tsx`: header `step={step === 'intro' ? 1 : 2}`; intro per `isIntro` (marks `01`/`02`, mark width 22, failure line removed, button "Continue with {source}" → `choose()`); `step === 'choose'` → `ChooseDataScreen`.
- `choose-data-screen.tsx`: scroll area padding 24/20/12, title 28 light lh 1.2, body 14 lh 1.5, list `borderTop` `line`. Android row: `Pressable` role `switch`, `accessibilityState={{ checked }}`, `accessibilityLabel={label}`, minHeight 64 incl. 10 vertical padding, gap 14; track 40×24 radius 12 (`accentLight` on, `lineStrong` off), knob 18 white at left 19/3. iOS row: plain `View`, minHeight 60 + 10 padding. Label 15 regular; use line mono 11, letterSpacing 0.55, `muted`, marginTop 4. Fixed footer: `borderTop` `line`, padding 12/20/24 + bottom inset, mono 11 centered count, 52-high button.

- [ ] **Step 5: Run to pass**

Run: `CI=1 npx jest src/features/connect && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 6: Commit** `feat(connect): choose data step and v3 intro (u8)`

### Task 2: Declined

**Files:**
- Create: `src/features/connect/components/declined-screen.tsx`
- Modify: `src/features/connect/hooks/use-connect.ts`, `src/features/connect/components/connect-screen.tsx`
- Test: create `src/features/connect/components/__tests__/declined.test.tsx`

**Interfaces:**
- Consumes: `useConnect()` from Task 1 (`retry`, `openSettings`, `continueWithout`).
- Produces: `DeclinedScreen({ os, onRetry, onOpenSettings, onContinue })`.

- [ ] **Step 1: Write declined.test.tsx**

- `AC 6 denied shows Declined and resets health`: `requestAccess` → `{ status: 'denied' }` → `NOT CONNECTED`, `That's fine. Your scores still work.`, reset spy called with `{ queryKey: ['health'] }`, no `router.*` call.
- `AC 6 rejection shows Declined, no MARKER`: reject `new Error('MARKER')` → Declined, `queryByText(/MARKER/)` null, reset called with `{ queryKey: ['health'] }`.
- `AC 8 retry reaches importing` (each of `denied` and rejection first): `Try again` → `Continue to Health Connect` enabled; press → second `requestAccess` call with the current switches; answer `granted` → `router.replace('/importing')`.
- `AC 7 Android copy and buttons`: body with `Health Connect`; hint `If Android stops asking, turn Volo on in Health Connect settings.`; buttons `Try again`, `Open Health Connect settings`, `Continue without it`.
- `try again keeps selection`: Sleep off, deny, `Try again` → Choose with `Sleep` `checked: false`, `5 OF 6 TYPES · READ ONLY`.
- `AC 7 open settings calls openSettings once, stays`; `settings rejection is swallowed`: `openSettings` rejects `MARKER` → still `NOT CONNECTED`, no `MARKER`.
- `AC 7 continue without it goes to Today`: `router.dismissTo` with `'/'`.
- `AC 10 iOS`: `platform: 'ios'`, deny → note text from spec AC 10, `Open Settings` → `openSettings` once; no `Try again`, no `Open Health Connect settings`.
- `AC 10 second visit asks again`: iOS, deny, unmount, mount `/connect` again, go to Choose, Continue → `requestAccess` called a second time.
- `AC 11 Not now on Declined goes to /activity`; header `Step 2 of 4`.
- `late answer after Not now does nothing` (`test.each` over `granted`, `denied`, rejection): deferred `requestAccess`, press Continue, press `Not now`, settle the answer → `dismissTo` called once (`/activity`), no `router.replace`, no `NOT CONNECTED`.
- `AC 9 granted after unmount never navigates`: deferred `requestAccess`, press Continue, unmount, resolve `granted` → no `router.replace`, no `dismissTo`.
- `AC 13 ?step=declined opens Declined in dev`.

- [ ] **Step 2: Run to fail** — `CI=1 npx jest src/features/connect/components/__tests__/declined.test.tsx`, FAIL (module not found).

- [ ] **Step 3: Implement**

- Hook: `retry()` → `setStep('choose')`; `openSettings()` → `void repository.openSettings().catch(() => {})`; `continueWithout()` → `exit(() => router.dismissTo('/'))`. `useExit` returns `{ exit, hasLeft }`; a sheet answer checks `hasLeft()` (non-consuming) before `setStep('declined')`; only navigation goes through `exit`.
- `declined-screen.tsx` per `isDenied`: label mono 11 letterSpacing 1.1 `warn`; title 28 light lh 1.2 mt 10; body 15 lh 1.55 mt 12 `textBody`; iOS note 14 lh 1.55 mt 12 `muted`; flex spacer; Android hint 13 lh 1.5 `muted` mb 12, `Try again` 52 filled, `Open Health Connect settings` 48 outlined `lineStrong` mt 8; iOS `Open Settings` 52 filled; `Continue without it` 48 text `accent` mt 8. Bottom padding 24 + inset.
- `connect-screen.tsx`: `step === 'declined'` → `DeclinedScreen`.

- [ ] **Step 4: Run to pass** — `CI=1 npx jest src/features/connect && npx tsc --noEmit`, PASS.

- [ ] **Step 5: Commit** `feat(connect): declined step (u8)`

### Task 3: iOS importing copy and rings label

**Files:**
- Modify: `src/features/connect/hooks/use-connect.ts` (`useImport` returns `os`), `src/features/connect/components/importing-screen.tsx`, `src/features/connect/components/intro-rings.tsx`
- Test: modify `src/features/connect/components/__tests__/connect-flow.test.tsx`

**Interfaces:** `useImport(): { os: string; rows: ImportRow[]; leave(to: '/' | '/activity'): void }`; `os` uses the same `__DEV__ && params.platform === 'ios'` rule as `useConnect` (extract one local `useOs()` helper in the hook file).

- [ ] **Step 1: Tests** — `AC 12 iOS importing copy`: `platform: 'ios'` → spec AC 12 body; press `Explore while it finishes` → `dismissTo('/')`. `AC 12 Android unchanged`: `Continue in background` and the phone body still render.
- [ ] **Step 2: Run to fail** — `CI=1 npx jest src/features/connect`.
- [ ] **Step 3: Implement** — importing picks body and label by `os`. `intro-rings.tsx`: source label drops `letterSpacing` and moves to `y={131.5}` (BLOOD keeps y 129 and spacing 1).
- [ ] **Step 4: Run to pass** — same command plus `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat(connect): iOS importing copy (u8)`

### Task 4: Render states and flows

**Files:**
- Modify: `src/shared/visual/scenario.ts`, `src/shared/visual/__tests__/scenario.test.ts`, `.maestro/visual/connect-android.yaml`, `.maestro/visual/connect-ios.yaml`
- Create: `.maestro/visual/{connect-choose,connect-ios-choose,connect-declined,connect-ios-declined,connect-ios-import}.yaml`

- [ ] **Step 1: Test** — in scenario.test.ts add `u8 AC 14 five connect step states`:
```ts
const online = { network: 'online' };
expect(scenarios['connect-choose']).toEqual({ route: { pathname: '/connect', params: { step: 'choose' } }, flags: online });
expect(scenarios['connect-ios-choose']).toEqual({ route: { pathname: '/connect', params: { platform: 'ios', step: 'choose' } }, flags: online });
expect(scenarios['connect-declined']).toEqual({ route: { pathname: '/connect', params: { step: 'declined' } }, flags: online });
expect(scenarios['connect-ios-declined']).toEqual({ route: { pathname: '/connect', params: { platform: 'ios', step: 'declined' } }, flags: online });
expect(scenarios['connect-ios-import']).toEqual({ route: { pathname: '/importing', params: { platform: 'ios' } }, flags: { network: 'online', health: 'importing' } });
```
- [ ] **Step 2: Run to fail** — `CI=1 npx jest src/shared/visual src/features/connect`.
- [ ] **Step 3: Implement** — add the five entries. Flows copy `connect-android.yaml`'s shape (`stopApp`, `openLink: healthdashboard://visual/<state>`, two `extendedWaitUntil`, `waitForAnimationToEnd`). Wait texts: connect-android/ios `Your blood shows where.*` then `Continue with Health Connect` / `Continue with Apple Health`; choose `What Volo will read` then `6 OF 6 TYPES.*`; ios-choose `What Volo will ask for` then `Continue to Apple Health`; declined `That's fine.*` then `Try again`; ios-declined `That's fine.*` then `Open Settings`; ios-import `Reading your history` then `11 SESSIONS`.
- [ ] **Step 4: Run to pass** — `CI=1 npx jest src/shared/visual src/features/connect && npx tsc --noEmit`.
- [ ] **Step 5: Commit** `test(visual): connect step render states (u8)`

### Task 5: Gates and visual loop

- [ ] **Step 1:** Guard capture already done in Task 1 Step 0.
- [ ] **Step 2:** Gates: `npx tsc --noEmit`; `npx expo lint`; `CI=1 npx jest`; `npx expo export --platform android --output-dir "$PWD/.cache/export"` then `rm -rf .cache/export`; spec AC 15 commands; the header `verify:`. All exit 0.
- [ ] **Step 3:** `bash scripts/visual/render.sh connect-android connect-ios connect-choose connect-ios-choose connect-declined connect-ios-declined connect-ios-import connect-import` (8 states, one call). Run the spec's Visual scope rows through §23 Compare; open side by sides only for `fail`/`unscored`; fix; at most 3 rounds. The installed debug APK is v2's (proposal ⚠): do not build one.
- [ ] **Step 4:** Re-run Step 2 if the loop changed a file. Commit `chore(connect): visual fixes (u8)` if any.
