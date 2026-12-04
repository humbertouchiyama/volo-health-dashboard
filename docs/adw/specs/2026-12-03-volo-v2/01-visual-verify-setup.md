```yaml
unit: u1
intent: volo-v2
depth: D3
packaging: chain A / sub-PR 1
after: []
verify: bash -c 'for f in scripts/visual/render.sh .maestro/visual/smoke.yaml src/shared/visual/__tests__/scenario.test.ts; do [ -f "$f" ] || { echo "VERIFY missing $f"; exit 1; }; done; grep -q "^## §23" .claude/adw/profile/build.md && grep -q "Exception, intent volo-v2" .claude/adw/profile/shared.md && grep -q "\.cache/visual/" .claude/adw/profile/shared.md && grep -q "\.claude/adw/visual/" .claude/adw/profile/shared.md && grep -qx "\.claude/adw/visual/" .gitignore && grep -q "EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start" scripts/visual/render.sh && ! grep -rn "console\." src/shared/visual src/app/visual && node -e "const a=require(\"./app.json\").expo,d=require(\"./package.json\").dependencies,b=JSON.parse(require(\"child_process\").execSync(\"git show main:app.json\")).expo,n=x=>[].concat(x)[0],o=k=>[].concat(a.plugins.find(x=>n(x)===k))[1]||{},s=JSON.stringify,f=[];a.name===\"Volo\"||f.push(\"name\");a.userInterfaceStyle===\"dark\"||f.push(\"style\");o(\"expo-splash-screen\").backgroundColor===\"#0A0A0C\"||f.push(\"splash\");o(\"expo-sqlite\").useSQLCipher===true||f.push(\"sqlcipher\");s(a.plugins.map(n))===s([\"expo-router\",\"expo-splash-screen\",\"react-native-health-connect\",\"expo-build-properties\",\"expo-sqlite\"])||f.push(\"plugins\");s(a.android.permissions)===s(b.android.permissions)&&s(a.android.blockedPermissions)===s(b.android.blockedPermissions)||f.push(\"permissions\");[\"expo-sqlite\",\"expo-secure-store\",\"expo-crypto\",\"expo-network\",\"expo-navigation-bar\",\"@expo-google-fonts/outfit\",\"@expo-google-fonts/jetbrains-mono\",\"@kingstinct/react-native-healthkit\",\"react-native-nitro-modules\"].forEach(p=>d[p]||f.push(p));if(f.length){console.error(\"VERIFY config \"+f.join(\",\"));process.exit(1)}" && R="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")" && [ "$(cut -d " " -f2 "$R/.claude/adw/visual/devbuild.txt")" = "$(cat package-lock.json app.json | shasum -a 256 | cut -c1-64)" ] && CI=1 npx jest src/shared/visual && npx tsc --noEmit && bash scripts/visual/render.sh smoke && magick identify -format "%wx%h" .cache/visual/smoke.png | grep -qx 780x1688'
merge: hold
```

designs:
- /Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/ (no artboard is built here; `png/Today.png`
  sets the facts §23 uses: 780x1688, background `#0A0A0C`, no status bar, no system navigation bar)

# u1: Visual verify setup, and every new native dependency of the intent

> **Executed by:** /adw:build §3.1 implementer. Plan: `docs/adw/plans/2026-12-03-volo-v2-01-visual-verify-setup.md`.

## Handoff decisions

- Q4 — When does the run build the dev APK: u1 builds and installs it on Pixel_8 from the u1 worktree before its verify, writes the stamp, rebuilds later only if native inputs differ (decided).
- run decision: 8082, owner's Metro keeps 8081 (render.sh Metro port, overridable by `VISUAL_PORT`).

## Answers that touch this unit

- **Q2** (owner, gate): the run builds the test app on the Pixel_8 emulator itself, after u1 lands on
  `adw/volo-v2`. This overrides repo-profile §4's owner-only rule for this intent. How it fits §4: see
  `## Design`, D-4.
- **Owner change** (forwarded): u1 fills repo-profile §23.
- Q1 and Q3 do not touch this unit (no permission and no screen change here).

## Problem

`/adw:build` §3.2a compares renders with the design only when repo-profile §23 exists. It does not:
`shared.md` says §19 to §24 are unused, and the repo has no render command, no Maestro flow and no
way to put the app into a named state. Seven screen units (u2, u7 to u12) carry `## Visual scope`
tables that need it. Separately, each native module added after the dev build needs a new build;
the run builds once (Q2), so every native dependency of the intent must land before that build.

## Change

1. **Dependencies** (`npx expo install`, one call): `expo-sqlite`, `expo-secure-store`, `expo-crypto`
   (u6 spec: key generation),
   `expo-network`, `expo-navigation-bar`, `@expo-google-fonts/outfit`,
   `@expo-google-fonts/jetbrains-mono`, `@kingstinct/react-native-healthkit`,
   `react-native-nitro-modules`. `expo-font` is already present.
2. **app.json**: `name` `Volo`; `userInterfaceStyle` `dark`; splash `backgroundColor` `#0A0A0C`;
   plugin `["expo-sqlite", { "useSQLCipher": true }]`. No permission, no HealthKit plugin (u5), no
   `expo-font` plugin.
3. **Scenario switch** (`src/shared/visual/`): a dev-only deep link `healthdashboard://visual/<state>`
   picks a named scenario, hides the system bars, then shows the scenario's route (or, for `smoke`, a
   calibration view). Route file `src/app/visual/[state].tsx`, thin.
4. **Render command** `scripts/visual/render.sh <state>...` and flow `.maestro/visual/smoke.yaml`.
5. **Profile**: `build.md` gains `## §23 — Visual verify`; `shared.md` updates its header line, §4
   (the Q2 exception) and §18 (image paths). `.gitignore` gains `.claude/adw/visual/`.

### Interfaces later units rely on

```ts
export type ScenarioFlags = { network: 'online' | 'offline' };  // u4, u6 widen with their own keys
export type Scenario = { route: Href | null; flags: ScenarioFlags };
export const scenarios: Record<string, Scenario>;              // u1 ships `smoke` only
export function resolveScenario(state: string | undefined, dev?: boolean): Scenario | null;
export function setActiveScenario(s: Scenario | null, opts?: { silent?: boolean }): void;
export function getActiveScenario(): Scenario | null;          // fakes read this at call time
export function useActiveScenario(): Scenario | null;          // useSyncExternalStore
```

`silent` sets the value without notifying: the view sets it in a `useState` initialiser (no
subscriber update during render) and notifies from `useEffect`. A screen unit adds a state by adding
one `scenarios` entry and one `.maestro/visual/<state>.yaml` (u2 `shell-today`, u7 connect/blocked
states, u8 today states, u9 `scores`/`area`, u10 `bio-age`, u11 `activity`, u12 `labs`).
`ScenarioFlags` stays an object type that u4 and u6 widen with new keys.
Fakes (u4 `FakeSource`, u6 fake transport) read `getActiveScenario()` on each call, never at
construction: the repository is built at module load, before the deep link is handled.

## Design

Brainstormed (superpowers:brainstorming; HARD-GATE satisfied by the owner's gate).

- **D-1 Native render on the emulator, adb screencap.** Chosen: debug APK on AVD `Pixel_8`, JS from a
  Metro started in the worktree, `adb exec-out screencap -p`. Rejected: Expo web plus a browser
  (other fonts, SVG and layout than the phone; the demo is native); Maestro `takeScreenshot`
  (output path and scaling less controlled than screencap).
- **D-2 Size by `wm size 780x1688` + `wm density 320`** (390x844 dp, 2 px/dp, the design's scale).
  Rejected: a new 390x844 AVD (machine config outside the repo; `wm` resets in one line).
- **D-3 Hide system bars and the cutout, never crop.** In scenario mode the root `StatusBar` gets
  `hidden` and `NavigationBar.setHidden(true)` runs; the script enables the AOSP
  `com.android.internal.display.cutout.emulation.noCutout` overlay. Safe-area insets are then 0, as
  the design assumes (its `VOLO` sits 35 dp from the top). Rejected: crop the bars (insets still push
  content down, so every crop would mismatch). `smoke` proves it twice: the calibration view shows
  `visual-ready` only when all four safe-area insets are 0, and the script requires the full top and
  bottom 80 px strips of the full-bleed `#0A0A0C` render to hold that one colour.
- **D-4 Q2 and §4: one dev build, from the u1 head, then a stamp.** `render smoke` in this unit's own
  verify needs an APK that holds the new native modules, so the u1 implementer builds it from the u1
  worktree after its gates pass and before §3.2a/verify; that head is what lands on `adw/volo-v2`, so
  the build Q2 asks for is this build. The build writes a stamp of its native inputs (`package-lock.json`,
  `app.json`) to `<main checkout>/.claude/adw/visual/devbuild.txt` (that folder also gets a
  `.gitignore` of `*`). The build first asserts `expo.sqlite.useSQLCipher=true` in the generated
  `android/gradle.properties`. u1's verify requires the stamp to match its tree. After u1 merges into
  `adw/volo-v2` the run compares the stamp with the branch and rebuilds only if they differ.
  `render.sh` warns (never fails) when the stamp differs from the worktree: renders use the fake
  source, so u4's permissions and u5's iOS plugin do not change them. The rule is written into
  `shared.md` §4 as an intent-scoped exception, so every later build step that provisions a worktree
  reads it from `adw/volo-v2` (⚠ the profile lands only there). Main checkout and its `android/` stay
  untouched; the phone is never installed to.
- **D-5 One flow per state, one Metro per call.** Rejected: one Metro per state via env var (a cold
  bundle per state breaks the 600000 ms budget).
- **D-6 Fonts load at runtime** (`useFonts` in u2), so u2 needs no rebuild; the `expo-font` plugin is
  rejected for that reason.
- **D-7 SQLCipher on now.** D8 marks it "to verify"; the flag must be in the one build. u6 checks
  `PRAGMA cipher_version` before use (docs: without SQLCipher `PRAGMA key` silently does nothing) and
  keeps its key in `expo-secure-store`.

## Acceptance criteria

- AC 1: `package.json` lists the nine packages of Change 1 (u6 relies on `expo-sqlite`,
  `expo-network`, `expo-secure-store`, `expo-crypto`) at versions `npx expo install` chose;
  `npx expo-doctor` passes (a network fault is §10, not a defect).
- AC 2: `app.json` is restored after `npx expo install` and hand-edited: `name` `Volo`,
  `userInterfaceStyle` `dark`, splash background `#0A0A0C`; plugin names are exactly `expo-router`,
  `expo-splash-screen`, `react-native-health-connect`, `expo-build-properties`, `expo-sqlite` in that
  order (so `expo-sqlite` once, with `useSQLCipher: true`, and no HealthKit entry); `android.permissions`
  and `blockedPermissions` equal `main`'s. Asserted by the verify's `node -e`, with the nine deps of AC 1.
- AC 3: `resolveScenario('smoke', true)` returns the smoke scenario; an unknown state, `undefined`, or
  `dev` false returns `null`. Tested in `src/shared/visual/__tests__/scenario.test.ts`.
- AC 4: `setActiveScenario` / `getActiveScenario` round-trip, and `useActiveScenario` re-renders a
  subscriber on change; a `silent` set notifies no one. Tested.
- AC 5: in a release bundle (`__DEV__` false) `healthdashboard://visual/<anything>` redirects to `/`
  and changes no state. Tested through `resolveScenario(…, false)` and the view's redirect.
- AC 6: `bash scripts/visual/render.sh smoke` writes `.cache/visual/smoke.png`, 780x1688, reached
  only once the calibration view saw zero insets, whose top and bottom 780x80 strips are each one
  colour, `#0A0A0C`. `render.sh` always starts Metro as `EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start`
  (verify greps it). It creates `.cache/visual/` and installs its restore trap before Metro starts,
  and restores only what it changed: the emulator is back at its own size, density, cutout and
  animation scales, the Pixel_8 cutout overlay, the immersive-confirmation setting and the app's
  `debug_http_host` preference; Metro is stopped.
- AC 6a: no `console.` in `src/shared/visual` or `src/app/visual` (verify greps it).
- AC 6b: `<main checkout>/.claude/adw/visual/devbuild.txt` holds the hash of the tree's
  `package-lock.json` + `app.json` (verify compares), and that folder has a `.gitignore` of `*`.
- AC 7: `render.sh` exit codes: 0 ok · 2 usage or no `.maestro/visual/<state>.yaml` · 3 no device
  (Pixel_8 did not boot) · 4 app not installed · 5 flow failed · 6 size or calibration wrong ·
  7 Metro did not start (its port busy: an environment fault, §10). Metro runs on host port
  `$VISUAL_PORT`, default 8082 (run decision: 8082, owner's Metro keeps 8081); the app is pointed at it by
  `debug_http_host` written with `run-as`, and that preference is restored after. `render.sh --boot` boots the
  AVD if needed, prints its serial and exits 0 or 3.
- AC 8: `render.sh` targets only the Pixel_8 serial (`adb -s`, `maestro --device`), never the
  attached phone.
- AC 9: `build.md` has `## §23 — Visual verify` with the ten rows of the plugin's
  `repo-profile-EXAMPLE.md` §23, every row a value; `shared.md` names §23 as used, §4 holds the Q2
  exception, §18 lists `.cache/visual/` and `.claude/adw/visual/`; `.gitignore` ignores
  `.claude/adw/visual/`.
- AC 10: the dev APK is built and installed on Pixel_8 per D-4, and the stamp exists.

## Trap domains

- **Permissions config.** No `app.json` permission change. `expo-network` merges
  `ACCESS_NETWORK_STATE` and `ACCESS_WIFI_STATE` from its own manifest (normal permissions, no
  health scope); the PR body names this. HealthKit packages add nothing on Android; their iOS
  entitlement and usage strings are u5's.
- **Health data.** Renders run with `EXPO_PUBLIC_HEALTH_SOURCE=fake` set by the script, so no image
  under `.cache/visual/` or `.claude/adw/visual/` can hold real health data. The emulator never
  reads the phone.
- **Logging.** `LogBox.ignoreAllLogs()` in scenario mode only hides overlays; no `console.*` added.
- **Storage.** SQLCipher flag only (D-7); no store is opened in this unit. No `AsyncStorage`.
- **Date/TZ.** The script never changes device time or zone; fixed clocks belong to u4/u6 fakes.
- **Sync/retry.** None.

## Visual scope

Visual scope: none — u1 builds the render mechanism; it changes no screen (the `smoke` state is a
calibration view, not a design artboard).

## Out of scope

Any screen, theme or font use (u2+); scenario flags beyond `network` (u4, u6); `docs/architecture.md`
and `AGENTS.md` updates (⚠ no unit owns them).
