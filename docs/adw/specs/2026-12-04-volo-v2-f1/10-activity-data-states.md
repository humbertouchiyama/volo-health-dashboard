```yaml
unit: u10
intent: volo-v2-f1
depth: D2
packaging: chain A / sub-PR 10
after: [u6, u9]
verify: bash -c 'f=src/features/activity/components/__tests__/activity-data-states.test.tsx; [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; CI=1 npx jest src/features/activity src/shared/health-blocked src/shared/health src/shared/visual && npx tsc --noEmit'
merge: hold
```

# u10: Activity with no sleep data, and iPhone no data

## Owner answers

- **Q1** — Request real resting heart rate permission (Distance travels under the Workouts switch): YES, and NO derived fallback — drop the derived resting-HR value. (gate) Here: "heart rate syncing" means heart-rate samples, never a resting value; Distance is not counted as its own type.
- **Q2** — iOS "Don't allow" cannot be detected: iOS Declined shows only when the system sheet request does not complete as granted; a real refusal normally lands on iOS no data. (decided) Here: the no-data screen is that landing place.
- **Q3** — Android Disconnect also revokes Health Connect grants and sets a saved "stopped" flag (iOS: flag only). (gate) Here: u7 owns what a stopped read returns; neither new state may show while stopped.
- **Q7** — Partial data (no sleep): keep weekly plan and sessions; the designed no-data block goes inside the Sleep tab. (decided)

## Problem

- Steps arrive but no sleep (phone only, no watch): the Sleep tab shows "—" and "No sleep recorded last night" (`use-activity.ts` `sleepMetric`), with no reason or next step, and the source line still says synced.
- On iPhone a HealthKit read that returns nothing draws the normal layout full of "—". HealthKit hides denial (`healthkit-source.ts` `access()`: "unnecessary" reads as granted), so the user is never told to check access.

## Designs

Under `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`: `CHANGES.md` B4, B5; `StateHealth.dc.html` (kinds `partial`, `iosnodata`); `png/StatePartial.png`, `png/StatePartialIOS.png`, `png/StateIOSNoData.png`.

## Needed from earlier units (their merged code wins)

- **u7** (`07-health-seam.md`): `HealthWeek.sleepNights` (0..7, distinct local wake dates in the week's 7 dates, its AC 9); sleep alone makes the week `ok`. It arrives with the week read, so there is no separate sleep query: pending, failed and return-to-app refetch are the week query's (`loading`; `error`, or data on screen wins; `HEALTH_WEEK_KEY` in `useRefreshOnReturn`). Stopped (its AC 6): `getAccess` is `denied` with `stopped: true`, `getWeek` is `permissionDenied`; `FakeSource` takes `store: memoryConnectionStore({ stopped: true })`.
- **u6:** the A8 plan rows and note; `BlockedView` without ™. **u1:** `formatDayMonth` in US order. **u8/u9:** if they extracted a dev `platform=ios` helper, reuse it.

## Change

Approach: rules stay in `buildActivityView`; the no-data screen is one more kind of the shared blocked view. Rejected: a new `HealthAccess` status for iOS no data (access is not known to be off, and it depends on a week read the gate does not make).

### Partial data (B4, Q7), both platforms

- **Applies** when at least one day of the week has non-null steps and `sleepNights` is 0, whether or not sleep is granted. u10 does no date math of its own. With sleep on some night but none last night, v2's "—" layout stays.
- **Syncing types**, out of 4 (Steps, Workouts, Heart rate, Sleep): steps; workouts if granted; heart rate if granted and any day has `heart`. Sleep never counts.
- **Source line**, green dot and green text, no "›": Android `HEALTH CONNECT · {n} OF 4 TYPES`; iOS `APPLE HEALTH · NO SLEEP DATA`.
- Title, plan, Steps and Heart tabs, sessions and footer are unchanged; Steps stays the default tab.
- **Sleep tab** replaces headline, link label and hypnogram with, top to bottom: `SLEEP · LAST 7 NIGHTS`; `No data`; seven dashed empty bars under `NO SLEEP RECORDED`, with the 7 day letters (all muted); the device hint; the detail line; the outlined button `Which devices work?`. Sizes and colours from `StateHealth.dc.html`; the button follows the text (no pinning, since sessions come after).
- Device hint, Android: `Your phone counts steps on its own. Sleep needs a watch or ring that shares data with Health Connect.` iOS: `Your iPhone counts steps on its own. Sleep needs an Apple Watch or another tracker that writes to Apple Health.`
- Detail: `Until then, {areas} insights use blood markers only. {syncing} are still syncing.` Areas = `targets.metricLinks.sleep` joined with " and " ("Brain"); without targets or areas the first sentence is dropped. Syncing = "Steps, workouts and heart rate", listing only syncing types ("Steps and workouts", "Steps").
- `Which devices work?` toggles a static note under the button; no link, no request. Android: `Any watch or ring whose app writes sleep to Health Connect works. Look for a Health Connect sharing setting in that app.` iOS: `An Apple Watch, or any tracker whose app writes sleep to Apple Health, works. Look for an Apple Health sharing setting in that app.`

### iPhone no data (B5, Q2)

- **Applies** on iOS when the week read is `empty` (so `sleepNights` is 0). It replaces the whole Activity body. Android `empty` keeps v2's layout.
- Drawn by `BlockedView` kind `noData`, copy exact from `StateHealth.dc.html` `iosnodata`: source `APPLE HEALTH · NO DATA SEEN` (amber), title, body, steps `01`–`03`, `WHAT STILL WORKS`, `Weekly plan paused · last data NONE` (the date instead of NONE when `getLastDataDate()` has one), `Open Settings`, `Check again`.
- `Open Settings` calls `repository.openSettings()`. A rejection re-reads access and shows `Couldn't open Settings. Try again.` if the view is still up; native text is never shown.
- `Check again` refetches every `['health']` query; it is disabled while the week read is in flight. Data found: the normal screen. Still nothing: the view stays. Return to the app already refetches (v2 u11 AC 13).

### Entry to Manage

Every Activity source line that stands for existing access is a link, and all go through one handler in `activity-screen.tsx` (today `router.push('/connect')`; u11 repoints that one place): the synced line, the partial line, the iOS no-data line, and a new muted `{HEALTH CONNECT | APPLE HEALTH} ›` line on the read-error view. Denied, not installed, unsupported and the gate's own error get none.

### Dev-only iOS render

`ActivityScreen`'s `os` defaults to `ios` when `__DEV__` and the route has `platform=ios` (as `useConnect` does), else `Platform.OS`; an explicit prop wins.

## Acceptance criteria

- **AC 1** Android, design week with `sleepNights: 0`, all types granted: source line `HEALTH CONNECT · 3 OF 4 TYPES`; plan, sessions and footer still shown; Sleep tab shows kicker, `No data`, 7 dashed bars, 7 letters, `NO SLEEP RECORDED`, the Android hint and `Until then, Brain insights use blood markers only. Steps, workouts and heart rate are still syncing.`; no `LINKED TO BRAIN`, no hypnogram.
- **AC 2** On iOS the line is `APPLE HEALTH · NO SLEEP DATA` and the hint is the iPhone one.
- **AC 3** Without heart data: `2 OF 4 TYPES`, "Steps and workouts are still syncing." Steps only: `1 OF 4 TYPES`, "Steps are still syncing." Without targets the detail has no "Until then" sentence.
- **AC 4** The 7-night window is u7's (its AC 9 proves the boundary); u10 consumes it: `sleep: null` with `sleepNights: 1` keeps v2's layout, with `0` applies the partial state. With no steps at all it does not apply.
- **AC 5** `Which devices work?` is a button; one press shows the platform note, a second hides it; nothing navigates or opens.
- **AC 6** iOS with `FakeSource` `empty` shows the B5 view with exact copy and no plan, tabs or sessions; Android with the same fake shows v2's empty layout.
- **AC 7** `Open Settings` calls `openSettings` once; a rejection with `MARKER` shows our line and never `MARKER`.
- **AC 8** `Check again` reads the week again and is disabled while that read hangs; a second `empty` result leaves the same view with the button enabled; a later read with data shows the ready screen.
- **AC 9** The synced, partial, iOS no-data and error source lines are links that each push the same target; the gate's blocked views have no link.
- **AC 10** With `Platform.OS` set to `android` in the test (jest-expo defaults to `ios`) and no `os` prop: route `platform=ios` shows the iOS copy; without the param the Android copy shows.
- **AC 11** States `activity-no-sleep`, `activity-no-sleep-ios`, `activity-ios-nodata` resolve to `/activity` (iOS ones with `platform: 'ios'`); the fake `noSleep` week is the ready week with `sleep: null`, `sleepNights: 0` and sleep history `empty`.
- **AC 12** With a stopped connection, on both platforms, the Activity route (gate and screen) with a `noSleep` or `empty` fake shows u7's no-access result: neither the partial source line or block nor the iOS no-data view renders.
- **AC 13** From the partial state, a return to the app (focus, and `AppState` `active`) whose read has `sleepNights` above 0 removes the partial line and block without a restart.
- **AC 14** Under `TZ=America/Sao_Paulo`, `getLastDataDate()` `2026-11-26` renders `Weekly plan paused · last data NOV 26` on the iOS no-data view (u1's US format, same calendar day).
- **AC 15** The ready, denied and not-installed Activity views are unchanged; nothing logs or stores data; no new permission or dependency.

## Visual scope

The partial rows crop the render lower than the design (797 px, measured between the Sleep tab row in `StatePartial.png` and the tab row in `Move.png`) because Q7 keeps the plan above. The partial source line keeps the synced line's box, so it renders 10 px lower than drawn, where `Move.png` has it.

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | activity-no-sleep | 0,138,780,36 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StatePartial.png@0,128,780,36 | baseline | A green line reads Health Connect, 3 of 4 types. |
| V2 | activity-no-sleep | 0,1030,780,76 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StatePartial.png@0,233,780,76 | baseline | The Sleep tab is selected with a violet underline. |
| V3 | activity-no-sleep | 0,1126,780,110 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StatePartial.png@0,329,780,110 | baseline | Sleep, last 7 nights, with a large grey No data under it. |
| V4 | activity-no-sleep | 0,1316,780,196 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StatePartial.png@0,519,780,196 | baseline | Seven dashed empty bars with No sleep recorded across them. |
| V5 | activity-no-sleep-ios | 0,138,780,36 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StatePartialIOS.png@0,128,780,36 | baseline | A green line reads Apple Health, no sleep data. |
| V6 | activity-no-sleep-ios | 0,1126,780,110 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StatePartialIOS.png@0,329,780,110 | baseline | The iPhone Sleep tab also shows a large grey No data. |
| V7 | activity-ios-nodata | 0,128,780,40 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateIOSNoData.png | baseline | An amber line reads Apple Health, no data seen. |
| V8 | activity-ios-nodata | 0,225,780,295 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateIOSNoData.png | baseline | The title says we are not seeing any Apple Health data, with the explanation below. |
| V9 | activity-ios-nodata | 0,545,780,355 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateIOSNoData.png | baseline | Three numbered checks separated by thin lines. |
| V10 | activity-ios-nodata | 0,935,780,175 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateIOSNoData.png | baseline | What still works, with the weekly plan paused and last data none. |
| V11 | activity-ios-nodata | 0,1265,780,205 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/StateIOSNoData.png | baseline | A violet Open Settings button above a Check again link. |
| G1 | activity | 0,0,780,1688 | base | baseline | The normal Activity screen is unchanged. |
| G2 | activity-denied | 0,0,780,1688 | base | baseline | The access-off view is unchanged. |
| G3 | activity-nohc | 0,0,780,1688 | base | baseline | The Health Connect missing view is unchanged. |

Not rendered (below the first viewport, covered by tests and the owner's phones): the hint, detail line, devices button and note. Real iOS behaviour is the owner's check.

## Trap domains (build.md §11)

Health data is read only through the shared repository and nothing is written. No `console.` calls, no health values in messages. 7-night windows use u7's local-date logic; no new date parsing. Refetches are idempotent reads. `app.json` and `package.json` untouched.

## Implementation

Use superpowers:test-driven-development. Paths are under `src/` unless they start with `.maestro`. Names in merged u1/u6/u7/u8/u9 code win over those here.

New shapes: `ActivityView.noSleep: { types: number; detail: string } | null`; ready and empty `ActivityState` gain `refresh(): void` and `refreshing: boolean`, plus `nothingSeen: boolean` (week `empty`); `BlockedKind` view prop gains `'noData'` with optional `onSecondary`, `onSource`, `secondaryDisabled`, `notice`.

| # | Files | Change | Command and expected result |
|---|---|---|---|
| 1 | read only: `shared/health/{health-repository,types,fake-source,connection-store,use-health-week}.ts`, `shared/health-blocked/*`, `features/activity/**`, `shared/visual/scenario.ts` | Check u7's `sleepNights` and stopped behaviour as merged. Before any code edit take the G1–G3 base renders (adw-build §3.2a step 0). | `bash scripts/visual/render.sh activity activity-denied activity-nohc` exits 0 |
| 2 | create `features/activity/components/__tests__/activity-data-states.test.tsx` | Failing tests for AC 1–14, reusing the providers and `expo-router` mock of `activity-screen.test.tsx` plus `useLocalSearchParams: jest.fn(() => ({}))`; always pass `os` except for AC 10 (`jest.replaceProperty(Platform, 'OS', 'android')`, restored after). Fakes are `Object.assign(new FakeSource(…), overrides)`. | `CI=1 npx jest src/features/activity/components/__tests__/activity-data-states.test.tsx` fails |
| 3 | `shared/health/fake-source.ts`, `shared/visual/scenario.ts` | `FakeHealthScenario` adds `'noSleep'`: ready week, `sleep: null`, `sleepNights: 0`, sleep history `empty`. Add the three scenarios (`activity-no-sleep` health `noSleep`; `-ios` same plus `params: { platform: 'ios' }`; `activity-ios-nodata` health `empty` plus the param). | `CI=1 npx jest src/shared/health src/shared/visual` passes |
| 4 | `features/activity/hooks/use-activity.ts` | Build `noSleep` from `week.sleepNights` per the Applies, Syncing and Detail rules; compute `nothingSeen`; no new query, and `useRefreshOnReturn` already refetches the week (AC 13 proves it); `refresh` = `client.refetchQueries({ queryKey: ['health'] })`, `refreshing` = week `isFetching`. | builder tests pass |
| 5 | create `features/activity/components/sleep-no-data.tsx` | `SleepNoData({ letters, os, detail })` with local open state for the note. SVG viewBox 350x140: rects x = i*(22+gap), y 30, 22x90, rx 1.5, stroke `#24252A`, dash `3 3`; label at 175,78 mono 11 muted spacing 0.8; letters baseline 134. Kicker mt 16; `No data` extraLight 32/35 muted mt 4; chart mt 14; hint 15/23.25 `textSoft` mt 18; detail 13/19.5 muted mt 10; button height 48, radius 6, border `lineStrong`, 15 `fg`, mt 24; note styled as detail, mt 10. testID `ghost-bar` per rect. | `npx tsc --noEmit` clean |
| 6 | `features/activity/components/metric-chart.tsx` | `MetricSection` takes `os`; when Sleep is selected and `view.noSleep`, render `SleepNoData` in place of headline, sub and chart. | AC 1–5 section tests pass |
| 7 | `shared/health-blocked/use-health-access.ts` | Export `useSettingsLink(): { failed: boolean; open(): void }`: awaits `openSettings`; on rejection sets `failed` and refetches `HEALTH_ACCESS_KEY`; `open` clears it. | `npx tsc --noEmit` clean |
| 8 | `shared/health-blocked/blocked-view.tsx` | `noData` copy and step list (row: border `line`, paddingVertical 13, gap 14; number monoMedium 11 `accent` width 20 pt 2; text 14/21 `textSoft`; list mt 20 with top border). Source row becomes a `Pressable` link only when `onSource` is given, same box (use `hitSlop`, no min height). `secondary` calls `onSecondary` when given; others stay inert. `pausedLine` gives NONE for `noData` without a date. `notice` sits above the primary button. | `CI=1 npx jest src/shared/health-blocked` passes |
| 9 | `features/activity/components/activity-screen.tsx` | `os` per "Dev-only iOS render"; one `openManage` handler; `SourceLine` takes text and colour (synced muted, partial green text, error muted); partial line text per platform. iOS and `nothingSeen` returns `BlockedView` kind `noData` (not inside `Frame`: it has its own), wired to `useSettingsLink`, `refresh`, `refreshing`, `openManage`, `getLastDataDate()`. | `CI=1 npx jest src/features/activity` : new tests pass |
| 10 | `features/activity/components/__tests__/activity-screen.test.tsx`, `shared/visual/__tests__/scenario.test.ts` | Jest's default OS is iOS: pass `os="android"` to the v2 empty-layout test; add `useLocalSearchParams` to the mock; add the scenario expectations (AC 11). No other assertion weakened. | `CI=1 npx jest` and `TZ=America/Sao_Paulo CI=1 npx jest src/features/activity` pass |
| 11 | create `.maestro/visual/{activity-no-sleep,activity-no-sleep-ios,activity-ios-nodata}.yaml` | Copy `activity.yaml`'s shape. Partial flows: open link, wait `THIS WEEK'S PLAN`, `tapOn: "Sleep"`, wait `No data`, `waitForAnimationToEnd`; no scrolling. No-data flow: wait `Check again`. | `bash scripts/visual/render.sh activity-no-sleep activity-no-sleep-ios activity-ios-nodata activity activity-denied activity-nohc` exits 0, then the §23 compare |
| 12 | all above | Profile gates 1–4, the `verify:` line, commit. | `npx tsc --noEmit && npx expo lint && CI=1 npx jest && npx expo export --platform android --output-dir .cache/export` pass; `rm -rf .cache/export`; `git commit -m "feat: add Activity partial-data and iOS no-data states"` |
