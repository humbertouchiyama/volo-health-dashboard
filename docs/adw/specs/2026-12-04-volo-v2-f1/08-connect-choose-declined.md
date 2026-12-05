```yaml
unit: u8
intent: volo-v2-f1
depth: D3
packaging: chain A / sub-PR 8
after: [u2, u7]
verify: bash -c 'for f in src/features/connect/components/__tests__/choose-data.test.tsx src/features/connect/components/__tests__/declined.test.tsx; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; CI=1 npx jest src/features/connect src/shared/visual src/shared/ui src/shared/labs && npx tsc --noEmit'
merge: hold
```

# u8 — Connect: new intro and importing copy, Choose data, Declined

Covers CHANGES.md A12, B1, B3. Designs (all under `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/`):
`png/Connect.png`, `png/ConnectIOS.png`, `png/ConnectChoose.png`, `png/ConnectIOSChoose.png`,
`png/ConnectDenied.png`, `png/ConnectIOSDenied.png`, `png/ConnectImport.png`, `png/ConnectIOSImport.png`;
source of truth for sizes and copy: `Connect.dc.html` blocks `isIntro`, `isChoose`, `isImport`, `isDenied`.
`ConnectSystem.png` is the OS sheet, not Volo UI: nothing to build.

## Owner answers

- **Q1** — Request real resting heart rate permission (Distance travels under the Workouts switch): YES, no derived fallback. Here: the Choose list has a "Resting heart rate" row that asks for u7's resting heart rate type; the Workouts row asks for workouts and distance.
- **Q2** — iOS "Don't allow" cannot be detected: iOS Declined shows only when the system sheet request does not complete as granted; a real refusal normally lands on iOS no data (u10).

## Problem

v2's `/connect` is one intro screen whose button fires the system sheet; a `denied` answer drops the
user on `/activity`, and a rejection shows an inline failure line. v3 adds step 2 (Choose data:
which types Volo asks for) and a Declined screen after the sheet, and rewrites the intro copy, the
iOS importing copy and the rings label spacing. The visual flows `connect-android`/`connect-ios`
wait for the old headline and button.

## Design

Chosen direction: **Choose and Declined are steps of the existing `/connect` route**, held as local
state in `useConnect` (`'intro' | 'choose' | 'declined'`). `ConnectScreen` keeps the header and
switches the body. Choose and Declined are presentational components fed by the hook.

| Decision | Chosen | Rejected, and why |
|---|---|---|
| Where the steps live | state inside `/connect` (proposal row) | New routes `/connect/choose`, `/connect/declined`: two more `src/app` files past the 8-file bound; Android back would work per step, but v2 never handled back inside the flow either |
| Sheet outcome mapping | `granted` → `/importing`; `denied` **or a rejection** → Declined; `notInstalled`/`updateRequired`/`unsupported` → `/activity` (v2 AC 3, the blocked view has the install action). Every answer resets `['health']`: u7's `stopped` flag means a rejection can follow a real grant | Keep v2's inline failure line for rejections: two error UIs for one event, and Q2 sends a failed iOS sheet to Declined. Android retries with "Try again"; iOS Declined has none (iOS asks once), so an iOS retry is re-entering `/connect` from Activity's blocked view, which requests again |
| Type list home | exported `CONNECT_TYPES` in `use-connect.ts` (u11 Manage reuses it) | New `data-types.ts`: a 9th production file, past the per-file mutation sweep bound (adw-core §4.2); dropping the rings fix instead would leave a visible artboard miss |
| Switch control | drawn switch (`Pressable`, role `switch`, 40×24 track, 18 knob) per artboard | RN `Switch`: native look and size differ per platform from the artboard |
| Reaching a step for renders | `__DEV__`-only route param `?step=choose\|declined`, like v2's `?platform=ios` | A scenario flag read by the hook: couples the feature to the visual registry for no gain |
| "Continue without it" | `router.dismissTo('/')` (artboard links Today: "your scores still work") | `/activity`: that is "Not now"'s target (v2 AC 4), kept distinct |
| Android selection | all six on; kept across Declined → "Try again" → Choose; memory only | Persisting it: v2 AC 17 forbids storage on the connect path |

Accepted gap (Q1): Android lets the user keep Resting heart rate on with Heart rate off. Whether u7's
read still shows a resting value then is not pinned here, and Volo asks for no extra permission to
cover it. The owner checks it on the phone.

Out of scope: hardware back inside the flow (as v2), anything that resumes an iOS import on next
launch (proposal ⚠: the copy only), the Done step and step 4 (u9), the system sheet itself.

## Capability needed from u7

`HealthRepository.requestAccess` accepts the list of `HealthDataType`s to ask for (omitted = all),
and `HealthDataType` has a resting heart rate member (07-health-seam: `requestAccess(types?: readonly
HealthDataType[])`, `restingHeartRate`, seven-entry `HEALTH_DATA_TYPES`). u7's merged names win.

## The change

- `use-connect.ts`: `CONNECT_TYPES` (six rows: id, label, use line, `reads: HealthDataType[]`);
  `useConnect` gains `step`, `selected`, `toggle(id)`, `choose()`, `retry()`, `openSettings()`,
  `continueWithout()`; `connect()` now requests the selected reads; `phase` loses `'failed'`.
  `useImport` returns `os` (same dev override). Labels/use lines (artboard `T`): Steps `ACTIVITY · DAILY GOAL` ·
  Workouts `WEEKLY PLAN · LIVER · METABOLIC` · Heart rate `HEART · LUNG TRENDS` · Resting heart rate
  `HEART TREND` · Sleep `BRAIN · RECOVERY` · VO₂ max `HEART · LONGEVITY`.
- `connect-screen.tsx`: intro copy and `01`/`02` marks (22 wide); renders Choose/Declined by step.
- New `choose-data-screen.tsx`, `declined-screen.tsx`: per `isChoose` / `isDenied`.
- `step-header.tsx`: `step` accepts 2.
- `intro-rings.tsx`: source label without letter spacing, baseline about y=131.5 (v3 draws it as an HTML span at top 120), so it sits slightly below BLOOD.
- `importing-screen.tsx`: iOS body and button label.
- `scenario.ts`: five states. `.maestro/visual/`: five new flows, two updated.

## Acceptance criteria

- **AC 1** Intro: headline "Your blood shows where you stand. Your days show where you're heading."; body "Link {source} so Volo can line up your steps, workouts, heart rate and sleep with your VOLO Scores, and build a weekly plan around the areas that need it."; notes `01` "Read only. Volo never writes to {source}." and `02` "You choose each data type, and can change it any time."; button "Continue with {source}". Pressing it shows Choose and calls no repository method.
- **AC 2** Choose, Android: `STEP 2 OF 4 · CHOOSE DATA`, title "What Volo will read", body "Each type shows which part of Volo uses it. Switching one off here means Volo won't ask for it. You confirm on the next screen."; six rows in `CONNECT_TYPES` order, each a switch (role `switch`, checked state) on by default; footer `N OF 6 TYPES · READ ONLY` follows the switches; with none on, "Continue to Health Connect" is disabled.
- **AC 3** Choose, iOS: title "What Volo will ask for", body "Each type shows which part of Volo uses it. On the next screen your iPhone lets you switch off any of them."; the same six rows with no switch; footer `6 TYPES · READ ONLY · YOU CHOOSE ON THE NEXT SCREEN`; button "Continue to Apple Health".
- **AC 4** "Continue to {source}" calls `requestAccess` once, disabled while pending. Android passes the union of the `reads` of rows that are on, in `HEALTH_DATA_TYPES` order (Workouts → `workouts`, `distance`; Resting heart rate → u7's type); iOS passes every type.
- **AC 5** `granted` resets `['health']` queries and replaces with `/importing` (v2 AC 2). `notInstalled`, `updateRequired`, `unsupported` reset and go to `/activity` (v2 AC 3).
- **AC 6** `denied` or a rejection resets `['health']` and shows Declined. No failure line exists on any step.
- **AC 7** Declined, Android: `NOT CONNECTED` (warn color), "That's fine. Your scores still work.", "VOLO Scores come from your blood. Without Health Connect, you won't get a weekly plan or see how your activity lines up with your results.", hint "If Android stops asking, turn Volo on in Health Connect settings."; "Try again" returns to Choose with the earlier switches; "Open Health Connect settings" calls `openSettings()` once, swallows a rejection, stays; "Continue without it" → `router.dismissTo('/')`.
- **AC 8** After `denied` or a rejection, Android "Try again" → Choose, Continue enabled; pressing it calls `requestAccess` again with the current switches, and `granted` then reaches `/importing`.
- **AC 9** A `granted`, `denied` or rejected answer that arrives after "Not now", "Continue without it" or unmount causes no navigation and no step change.
- **AC 10** Declined, iOS: same label, title and body with "Apple Health", plus "iPhone keeps your Health choices private, so Volo can't see what you allowed. Volo only asks once, so to allow access later go to Settings › Health › Data Access & Devices › Volo."; "Open Settings" calls `openSettings()` (rejection swallowed); "Continue without it" → `/`. A later visit to `/connect` (Activity's iOS blocked button) calls `requestAccess` again from Choose.
- **AC 11** Header: intro 1 dash lit, Choose and Declined 2 (`Step 2 of 4`). "Not now" on every step goes to `/activity` and requests nothing (v2 AC 4).
- **AC 12** Importing on iOS: body "This runs on your iPhone. Keep Volo open to finish faster; anything left continues next time you open the app."; button "Explore while it finishes" (same action as v2's "Continue in background"). Android unchanged. `?platform=ios` forces it in `__DEV__` only.
- **AC 13** In `__DEV__` only, `?step=choose` or `?step=declined` opens `/connect` on that step; any other value, or a release build, opens the intro. A release build also ignores `?platform=ios`.
- **AC 14** Render states `connect-choose`, `connect-ios-choose`, `connect-declined`, `connect-ios-declined`, `connect-ios-import` exist with flows; `connect-android`/`connect-ios` flows wait for the new headline and button.
- **AC 15** A `MARKER` rejection never shows on any step. `bash -c '! grep -rn "console\." src/features/connect src/shared/health-blocked'` passes. The connect feature stores nothing itself (only u7's stopped flag is saved, inside the health layer): `bash -c '! grep -rniE "AsyncStorage|SecureStore|secure-store|SQLite" src/features/connect src/shared/health-blocked'` passes.
- **AC 16** The header `verify:` exits 0; `npx expo lint` passes.

**Device-only (declared skip):** the real Health Connect and HealthKit sheets with a partial type
list, "Open Health Connect settings"/"Open Settings" landing, the iOS second-visit request, and
the Resting-on/Heart-rate-off gap are the owner's phone checks.

## Visual scope

Crops measured on the design PNGs (content bands found by a row scan, padded), full width. Limits: profile §23, none calibrated.

| id | state | crop | design | limit | check |
|---|---|---|---|---|---|
| V1 | connect-android | 0,270,780,310 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Connect.png | baseline | The left ring reads HC in grey with tight letters and sits slightly below BLOOD |
| V2 | connect-android | 0,690,780,470 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Connect.png | baseline | Headline reads Your blood shows where you stand and the body starts Link Health Connect |
| V3 | connect-android | 0,1400,780,250 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/Connect.png | baseline | Notes are numbered 01 and 02 and the violet button says Continue with Health Connect |
| V4 | connect-ios | 0,270,780,310 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOS.png | baseline | The left ring reads HEALTH and sits slightly below BLOOD |
| V5 | connect-ios | 0,690,780,470 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOS.png | baseline | Same headline and the body starts Link Apple Health |
| V6 | connect-ios | 0,1400,780,250 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOS.png | baseline | Notes 01 and 02 and the button says Continue with Apple Health |
| V7 | connect-choose | 0,50,780,50 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectChoose.png | baseline | Two of four dashes are lit and Not now sits at the right |
| V8 | connect-choose | 0,170,780,270 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectChoose.png | baseline | STEP 2 OF 4 then What Volo will read and the three-line body |
| V9 | connect-choose | 0,465,780,790 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectChoose.png | baseline | Six rows from Steps to VO2 max each with a use line and a violet switch on |
| V10 | connect-choose | 0,1455,780,195 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectChoose.png | baseline | Footer says 6 OF 6 TYPES and the button says Continue to Health Connect |
| V11 | connect-ios-choose | 0,170,780,230 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSChoose.png | baseline | Title reads What Volo will ask for with the two-line iPhone body |
| V12 | connect-ios-choose | 0,425,780,990 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSChoose.png | baseline | The same six rows, taller, with no switches |
| V13 | connect-ios-choose | 0,1455,780,195 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSChoose.png | baseline | Footer says YOU CHOOSE ON THE NEXT SCREEN and the button says Continue to Apple Health |
| V14 | connect-declined | 0,50,780,50 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDenied.png | baseline | Two dashes lit and Not now at the right |
| V15 | connect-declined | 0,170,780,355 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDenied.png | baseline | Amber NOT CONNECTED over That's fine. Your scores still work. and the Health Connect body |
| V16 | connect-declined | 0,1205,780,410 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectDenied.png | baseline | Settings hint then Try again filled, Open Health Connect settings outlined, Continue without it as violet text |
| V17 | connect-ios-declined | 0,170,780,550 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSDenied.png | baseline | Apple Health body and the grey note ending Data Access & Devices › Volo. |
| V18 | connect-ios-declined | 0,1410,780,205 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSDenied.png | baseline | Open Settings filled and Continue without it as violet text |
| V19 | connect-ios-import | 0,310,780,90 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSImport.png | baseline | Body reads This runs on your iPhone. Keep Volo open to finish faster |
| V20 | connect-ios-import | 0,1525,780,125 | /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v3/png/ConnectIOSImport.png | baseline | Outlined button says Explore while it finishes |
| G1 | connect-import | 0,170,780,880 | base | baseline | Android importing title, phone body and the five rows look as before |
| G2 | connect-import | 0,1525,780,125 | base | baseline | Android button still says Continue in background |
| G3 | connect-android | 0,50,780,50 | base | baseline | Intro header still lights one dash |

The iOS import row counts (612 / 148) are u9's (Q6); no row compares them here.
