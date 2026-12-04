# u1 Visual verify setup — Implementation Plan

> **Executed by:** /adw:build §3.1 implementer.

**Goal:** Fill repo-profile §23 with a working render command, a dev-only scenario switch and a
`smoke` calibration state; install every new native dependency of volo-v2; build the dev APK once.

**Architecture:** Debug APK on AVD `Pixel_8`, JS from Metro in the worktree (`EXPO_PUBLIC_HEALTH_SOURCE=fake`).
A deep link `healthdashboard://visual/<state>` sets the active scenario, hides system bars, then shows
the scenario's route. `render.sh` sizes the emulator to 390x844 dp at 2x, runs one Maestro flow per
state, screencaps, restores.

**Tech Stack:** Expo SDK 58 (docs v58.0.0), RN 0.88, expo-router, expo-status-bar, expo-navigation-bar
(`NavigationBar.setHidden`), Jest (`jest-expo`), Maestro 2.0.10, adb 35.0.2, ImageMagick 7.1.2.

**Spec:** `docs/adw/specs/2026-12-03-volo-v2/01-visual-verify-setup.md` (ACs, Design D-1 to D-7).

Gates are repo-profile §5 1 to 5 (`package.json` and `app.json` change). Commit after each task;
messages `feat(visual): …`, `chore(deps): …`, `docs(profile): …`.

---

### Task 1: Install the intent's native dependencies (AC 1)

- [ ] From the worktree root, one call:
  `npx expo install expo-sqlite expo-secure-store expo-crypto expo-network expo-navigation-bar @expo-google-fonts/outfit @expo-google-fonts/jetbrains-mono @kingstinct/react-native-healthkit react-native-nitro-modules`
- [ ] `npx expo install` may append config plugins and rewrite `app.json`: run
  `git checkout -- app.json` right after it, so `app.json` changes only by Task 2's hand edits.
- [ ] `npx expo-doctor`. A version warning on a non-Expo package (HealthKit, Nitro) that names no
  fix is noted in the PR body, not fixed by hand-pinning. A network fault: repo-profile §10.
- [ ] Commit `chore(deps): native dependencies for volo-v2`.

### Task 2: app.json (AC 2)

- [ ] `expo.name` → `"Volo"`. `expo.userInterfaceStyle` → `"dark"`.
- [ ] `expo-splash-screen` plugin options: `backgroundColor` → `"#0A0A0C"` (image unchanged).
- [ ] Append plugin `["expo-sqlite", { "useSQLCipher": true }]` after `react-native-health-connect`.
- [ ] Hand edits only. Leave the `android.permissions` and `blockedPermissions` lines, `allowBackup`,
  `slug`, `scheme`, `package` byte-for-byte. No HealthKit plugin entry (u5). Check:
  `git diff main -- app.json | grep -i permission` prints nothing, and the spec's `verify` `node -e`
  assertion passes (expo-sqlite plugin exactly once, `useSQLCipher` true, no HealthKit entry).
- [ ] Commit.

### Task 3: Ignore the pack and base renders

- [ ] `.gitignore`: add `.claude/adw/visual/` on the line after `.cache/`. Commit.

### Task 4: Scenario store, test first (AC 3, AC 4, AC 5)

Files: `src/shared/visual/scenario.ts`, `src/shared/visual/__tests__/scenario.test.ts`.

- [ ] Write the test first (superpowers:test-driven-development):
  - `resolveScenario('smoke', true)` equals `scenarios.smoke`; `smoke.route` is `null`, `flags.network` `'online'`.
  - `resolveScenario('nope', true)`, `resolveScenario(undefined, true)`, `resolveScenario('smoke', false)` → `null`.
  - `setActiveScenario(scenarios.smoke)` then `getActiveScenario()` is it; `setActiveScenario(null)` clears.
  - `renderHook(() => useActiveScenario())` (Testing Library) reads `null`, then, inside `act`,
    after `setActiveScenario(scenarios.smoke)`, reads smoke.
  - `setActiveScenario(scenarios.smoke, { silent: true })`: `getActiveScenario()` is smoke, a
    subscribed listener (`jest.fn()`) was not called; a later `setActiveScenario(scenarios.smoke)` calls it.
  - `afterEach(() => setActiveScenario(null))`.
- [ ] `CI=1 npx jest src/shared/visual` → red (module missing).
- [ ] Implement exactly the spec's interface. Module-level `let active`, a `Set` of listeners,
  `useSyncExternalStore(subscribe, getActiveScenario)`. `resolveScenario(state, dev = __DEV__)`
  returns `null` unless `dev` and `Object.hasOwn(scenarios, state)`. `Href` from `expo-router`.
  One-line comment above `ScenarioFlags`: `// Fakes read these per call; u4/u6 add keys (spec 01 D-4).`
- [ ] Green. Commit.

### Task 5: Scenario view, route, root status bar (AC 5, D-3)

Files: `src/shared/visual/visual-scenario.tsx`, `src/shared/visual/__tests__/visual-scenario.test.tsx`,
`src/app/visual/[state].tsx`, `src/app/_layout.tsx`.

- [ ] Test first: render `<VisualScenario state="nope" />` with `expo-router`'s `Redirect` mocked
  (`jest.mock('expo-router', …)` returning a component that renders `Text` of its `href`) → shows `/`;
  `getActiveScenario()` stays `null`. `state="smoke"` → `getByTestId('visual-ready')`, active is smoke.
  Mock `expo-navigation-bar` (`setHidden: jest.fn()`) and assert it was called with `true`.
- [ ] `visual-scenario.tsx`: `scenario = resolveScenario(state)`; `null` → `<Redirect href="/" />`.
  Else: `setActiveScenario(scenario, { silent: true })` and `LogBox.ignoreAllLogs()` in a `useState`
  initialiser (fakes see it on their first call; no subscriber is notified during render); one
  `useEffect` → `setActiveScenario(scenario)` (notifies, so `_layout` hides the status bar) and
  `NavigationBar.setHidden(true)`; `scenario.route` → `<Redirect href={scenario.route} />`; else the
  calibration view: full-bleed `View` `flex: 1`, `backgroundColor: '#0A0A0C'`, centred `Text`
  `VISUAL SMOKE` colour `#8B8D94` (centre only: the probed strips stay clear). It reads
  `useSafeAreaInsets()` and sets `testID="visual-ready"` only when top, right, bottom and left are all
  0; otherwise `testID="visual-insets"` and the text shows the four insets, so the flow times out
  (exit 5) instead of passing on a shifted layout. Tests: wrap in `SafeAreaProvider` with
  `initialMetrics` zero insets → `visual-ready`; top 24 → no `visual-ready`, `visual-insets` present.
  No `console.*` anywhere in `src/shared/visual` or `src/app/visual` (verify greps it).
- [ ] `src/app/visual/[state].tsx` (under 15 lines): `useLocalSearchParams<{ state: string }>()`,
  render `<VisualScenario state={state} />`.
- [ ] `_layout.tsx`: `<StatusBar style="auto" hidden={useActiveScenario() !== null} />` (call the hook at
  the top of `RootLayout`); add `<Stack.Screen name="visual/[state]" />`. Nothing else changes.
- [ ] `npx tsc --noEmit` (typed routes: if `Href` rejects `/visual/[state]` in a fresh worktree, run `npx expo export --platform android --output-dir "$WT/.cache/export"`
  once to generate `.expo/types`, then delete `.cache/export`). Green. Commit.

### Task 6: Maestro flow `.maestro/visual/smoke.yaml`

```yaml
appId: dev.practice.healthdashboard
---
- stopApp
- openLink: healthdashboard://visual/smoke
- extendedWaitUntil:
    visible:
      id: visual-ready
    timeout: 180000
- waitForAnimationToEnd
```

Later states copy it with their own link and a wait on their own text or `testID`. Commit.

### Task 7: `scripts/visual/render.sh` (AC 6, AC 7, AC 8)

`#!/usr/bin/env bash`, `set -uo pipefail`, run from the worktree root. Constants: `AVD=Pixel_8`,
`APP=dev.practice.healthdashboard`, `EMU="$HOME/Library/Android/sdk/emulator/emulator"`,
`MAESTRO="$HOME/.maestro/bin/maestro"`, `OUT=.cache/visual`, `BG=0A0A0C`.
Functions, in order:

1. `find_serial`: for each `adb devices` line starting `emulator-`, `adb -s "$s" emu avd name | head -1`
   equals `Pixel_8` → echo it.
2. `boot`: `find_serial` or start `nohup "$EMU" -avd Pixel_8 -no-snapshot-save -no-boot-anim >/dev/null 2>&1 &`,
   then poll (2 s steps, at most 120 tries) for a serial and `getprop sys.boot_completed` = `1`.
   None → `exit 3`. `--boot` as the only argument: print the serial, `exit 0`.
3. Usage: no state → `exit 2`. Each state needs `.maestro/visual/$state.yaml`, else `exit 2` before
   any device work.
4. `adb -s "$S" shell pm path "$APP"` empty → `echo "render: app not installed — see shared.md §4"; exit 4`.
5. Stamp check: `R="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"`;
   if `$R/.claude/adw/visual/devbuild.txt` second field differs from
   `cat package-lock.json app.json | shasum -a 256 | cut -c1-64` → print
   `render: dev build stale (native inputs changed); renders continue` to stderr. Never exit.
6. `mkdir -p "$OUT"`. Then `trap restore EXIT`, before anything changes. `restore` undoes only what
   a flag says was done, and keeps the script's exit code: `MPID` set → `pkill -P "$MPID"; kill "$MPID"`;
   `REVERSED=1` → `adb reverse --remove tcp:$PORT`; `PREF_SET=1` → put the app's saved prefs file back (or remove ours); `SIZED=1` → `wm size reset; wm density reset`;
   `ANIM_SAVED=1` → put the three saved animation scales back; `OVERLAY_ON=1` → disable the overlay.
7. Metro (run decision: 8082, owner's Metro keeps 8081; `PORT=${VISUAL_PORT:-8082}`): `lsof -nP -iTCP:$PORT -sTCP:LISTEN` busy → `exit 7`. Start, always with the fake source
   (this exact text; the verify greps it):
   `CI=1 EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start --port "$PORT" --clear >"$OUT/metro.log" 2>&1 &`,
   `MPID=$!`; poll `curl -s localhost:$PORT/status` for `packager-status:running` (at most 90 × 2 s),
   else `exit 7`. `adb -s "$S" reverse tcp:$PORT tcp:$PORT`; `REVERSED=1`. Before each flow: `pm clear` the app and write
   `debug_http_host=localhost:$PORT` into its default prefs with `run-as` (the flow has no `clearState`).
8. Prepare device, saving old values first, setting each flag right after its change:
   `wm size 780x1688`, `wm density 320` (`SIZED=1`);
   `settings put global {window_animation_scale,transition_animation_scale,animator_duration_scale} 0`
   (`ANIM_SAVED=1`); `cmd overlay enable com.android.internal.display.cutout.emulation.noCutout` only if
   `cmd overlay list` shows it `[ ]` (disabled) before (`OVERLAY_ON=1`).
9. Per state: `"$MAESTRO" --device "$S" test ".maestro/visual/$state.yaml"` non-zero → `exit 5`.
   `adb -s "$S" exec-out screencap -p > "$OUT/$state.png"`. `magick identify -format "%wx%h"` not
   `780x1688` → `exit 6`. For `smoke` only, the full top and bottom 80 px strips (where a status bar,
   cutout, navigation bar or gesture handle would draw) must each be one colour, `#0A0A0C`:
   `magick "$OUT/smoke.png" -alpha off \( +clone -crop 780x80+0+0 +repage -format "%k %[hex:p{0,0}] " -write info: +delete \) -crop 780x80+0+1608 +repage -format "%k %[hex:p{0,0}]\n" info:`
   must print exactly `1 0A0A0C 1 0A0A0C` (`%k` = distinct colours; tried on the design PNGs), else
   `exit 6` with the line printed.
10. Print `render <state> → <path>` per state; `exit 0`.

No `sleep`-free busy loops without a bound; no lock file (one emulator, one port: callers serialize,
§23). `chmod +x`. Lint by eye: every expansion quoted. Commit.

### Task 8: Profile (AC 9)

- [ ] `shared.md` header line: `Sections §19 to §24 are not used.` →
  `§23 (visual verify) is in build.md. §19 to §22 and §24 are not used.`
- [ ] `shared.md` §4, append:

  > **Exception, intent volo-v2 (owner answer Q2).** The run builds the debug APK on AVD `Pixel_8`
  > itself. Built once by the u1 implementer, from the u1 worktree after its gates pass and before
  > §3.2a; after u1 merges into `adw/volo-v2`, rebuild only when the stamp differs from that branch.
  > From the worktree root, in the background with one blocking wait:
  > `R="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"; S="$(bash scripts/visual/render.sh --boot)" && npx expo prebuild --platform android --no-install && grep -qx "expo.sqlite.useSQLCipher=true" android/gradle.properties && ( cd android && ./gradlew :app:assembleDebug -PreactNativeArchitectures="$(adb -s "$S" shell getprop ro.product.cpu.abi | tr -d '\r')" ) && adb -s "$S" install -r android/app/build/outputs/apk/debug/app-debug.apk`
  > then write the stamp: `mkdir -p "$R/.claude/adw/visual" && printf '*\n' > "$R/.claude/adw/visual/.gitignore" && printf '%s %s\n' "$(git rev-parse HEAD)" "$(cat package-lock.json app.json | shasum -a 256 | cut -c1-64)" > "$R/.claude/adw/visual/devbuild.txt"`.
  > `android/` stays in that worktree and goes with it. Never the main checkout, never the phone.

- [ ] `shared.md` §18, add: `.cache/visual/` (renders and `metro.log`, per worktree: removed with it) ·
  `.claude/adw/visual/` in the main checkout (sign-off packs, base renders, `devbuild.txt`;
  gitignored; cleanup never touches it).
- [ ] `build.md`, append the section below verbatim (exact §23 row names from the plugin's
  `docs/repo-profile-EXAMPLE.md`).

```markdown
## §23 — Visual verify

| | |
|---|---|
| **Renders** | `bash scripts/visual/render.sh <state>...` from the worktree root. A state is the stem of `.maestro/visual/<state>.yaml` (the `state` column). Boots AVD `Pixel_8` if needed and pins its serial (a phone is also on adb); starts its own Metro from the worktree with `EXPO_PUBLIC_HEALTH_SOURCE=fake` on host port `$VISUAL_PORT` (default 8082; run decision: 8082, owner's Metro keeps 8081), clears the app's data and points it at that Metro (`debug_http_host` via `run-as`, restored after); sizes the emulator to 390x844 dp at density 320, hides system bars and the cutout (disables the `com.android.internal.emulation.pixel_8` overlay, confirms the immersive prompt); runs each flow (deep link `healthdashboard://visual/<state>`); writes `.cache/visual/<state>.png`; restores the emulator; stops Metro. Exit: 0 ok · 2 usage or no flow · 3 no device · 4 app not installed (shared.md §4) · 5 flow failed · 6 size or calibration wrong · 7 Metro did not start (its port busy: §10). One call renders many states; under 600000 ms for up to 8. Renders use the installed debug APK; a stale-build warning is not a failure. A new state = one `scenarios` entry in `src/shared/visual/scenario.ts` and one flow |
| **Size** | Render and design are both 780x1688 (390x844 at 2x), no status or navigation bar on either, so a crop uses the same `x,y,w,h` on both. `@x,y,w,h` only when the design draws the area elsewhere |
| **Compare** | `magick \( "<render>" -crop <w>x<h>+<x>+<y> +repage \) \( "<design or base>" -crop <w>x<h>+<x>+<y> +repage \) -alpha off -metric RMSE -compare -format "%[distortion]\n" info:` prints RMSE on a 0 to 1 scale (0 = identical) |
| **Side by side** | `magick montage \( "<design or base>" -crop <crop> +repage \) \( "<render>" -crop <crop> +repage \) -tile 2x1 -geometry +8+0 -background '#FF00FF' "<out>.png"` (design left, render right) |
| **References** | `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/<Stem>.png`, absolute, outside the repo, so every worktree and a fresh verify worktree read the same file. Where a PNG lacks a loop-drawn SVG label, `<Stem>.dc.html` beside it is the truth |
| **Guard capture** | Before its first code edit, the implementer renders each `G` state in its own worktree and copies it to `<main checkout>/.claude/adw/visual/<slug>/base/<unit>/<state>.png`. A state with no flow at `<BASE>` exits 2: its `G` rows are `no image` |
| **Limits** | `baseline` for `V` and `G` rows: none calibrated |
| **Max rounds** | 3 |
| **Sign-off** | `end of run` |
| **Blind spots** | No §5 gate sees `scripts/visual/**` or `.maestro/**`: the render is their only check. A render cannot show real health data, the system permission sheet, iOS, animation, touch, or anything below the first viewport |
```

- [ ] Commit `docs(profile): §23 visual verify, Q2 dev build, §18 image paths`.

### Task 9: Gates

- [ ] repo-profile §5 gates 1 to 5 in the worktree; delete `.cache/export` after gate 4.
  `CI=1 npx jest` file count = main's count + 2.

### Task 10: Dev build (AC 10, Q2)

- [ ] Run the shared.md §4 exception commands from this worktree, in one background Bash call; wait
  once with a blocking Monitor on its exit. A Gradle failure from a new native package (Nitro,
  HealthKit on Android) is a fix cycle: report the package and the first error line, do not drop the
  package without the owner.
- [ ] `adb -s "$S" shell pm path dev.practice.healthdashboard` prints a path; the stamp file exists.

### Task 11: Verify

- [ ] Run the spec's `verify:` verbatim. It also asserts, by `node -e`, the `app.json` values, the
  exact plugin list, unchanged permissions and the nine `package.json` dependencies; by `grep`, the
  §4 exception, the §18 paths, the `.gitignore` line, the fake source in `render.sh` and no
  `console.` in the visual code; and that the dev-build stamp matches this tree. Then check AC 6's restore by hand once:
  `adb -s "$S" shell wm size` prints only `Physical size: 1080x2400`; `lsof -iTCP:8082 -sTCP:LISTEN` prints nothing.
- [ ] PR body `## For your check`: the §23 Blind spots second list; that `expo-network` adds
  `ACCESS_NETWORK_STATE` and `ACCESS_WIFI_STATE` through its own manifest; the HealthKit/Nitro
  compatibility with RN 0.88 is seen on Android only (iOS: no gate, ⚠).
