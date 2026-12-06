## §5 — Gates, cheapest first

Run in the worktree. `<BASE>` is the caller's diff anchor.

| # | Command | Runs when | Notes |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | any `src/` change | |
| 2 | `npx expo lint` | an ESLint config exists | `eslint.config.js`. |
| 3 | `CI=1 npx jest` | a Jest config exists | `jest-expo` plus Testing Library. `CI=1` forces run mode. Gate on the reported **file count**. |
| 4 | `npx expo export --platform android --output-dir "$WT/.cache/export"` | any `src/` change | Catches bundling errors `tsc` cannot see. Delete `.cache/export` after. |
| 5 | `npx expo-doctor` | `package.json` or `app.json` changed | Needs network. A network failure is an environment fault (§10), not a defect. |

No audit script, no gate script.

**Gate commands with `cd` run as subshells** against the worktree path.

### The `verify:` command allowlist

A spec's `verify:` first token must be one of: `cd` `npx` `npm` `CI=1` `bash` `grep` `git` `node`.
Any other tool wraps in `bash -c '…'`.

## §6 — Layer map — which gates a diff obligates

| Diff contains | Gates |
|---|---|
| `src/` | §5 gates 1 to 4 |
| `package.json`, `app.json`, `package-lock.json` | §5 gates 1 to 5 |
| `scripts/**`, `.maestro/**` | §5 gate 3 (`expo lint` does not lint them) |
| docs / `.claude` only | skip all code gates; say `verification: N/A — docs-only, no code gates apply` |

A native, on-device check (permission dialog, Health Connect data) cannot run in a gate. It is a
**declared skip** and blocks auto-merge: the owner checks it on the phone.

## §7 — Gate files — the tripwire list

```
package.json  tsconfig.json  app.json  eslint.config.js  jest.config.js
```

## §9 — CI coverage

No `.github/` workflows. **No CI runs on any PR**: the gates in §5 are the only check.

## §11 — Trap domains

| Domain | Match |
|---|---|
| health data | `react-native-health-connect\|readRecords\|aggregateRecord\|aggregateGroupByPeriod\|requestPermission\|HealthKit\|react-native-healthkit\|requestAuthorization\|query(Category\|Quantity\|Statistics\|Workout)` |
| secrets and storage | `SecureStore\|AsyncStorage\|token\|Authorization` |
| logging | `console\.(log\|info\|warn\|error\|debug)` |
| date/TZ | `new Date\(\|toISOString\|getTimezoneOffset\|Intl\.` |
| sync and queue | `idempot\|queue\|retry\|backoff` |
| permissions config | `app\.json` or `AndroidManifest` changes touching `permission` |

Additional trap domain a critical pass names: any new analytics or crash SDK (health data must not reach it).

## §21 — App smoke

| | |
|---|---|
| **Launch** | `bash scripts/smoke/smoke.sh launch --pr <N> --sha <sha> --cases <file> --devices <token,token> [--screens <file>]` from the caller's checkout root (`--pr 0 --base <ref>` before the PR exists). It prints, on its stdout only, `adw-lock: taken <epoch>` (or `adw-lock: held by <holder> since <epoch>` and exit 3), then `run: <dir>` (the run folder `<run>` every row below uses) and `supervisor: <pid>`, and returns in seconds. Exit 0 started · 2 usage, a bad case file or device word (`launch: <reason>`, `cases: <reason>`) · 3 lock held · 4 refused, printing `launch: <reason>`: `EXPO_PUBLIC_LABS_API_URL` set, a `.env*` file at the sha, port 8083 busy, `emulator-5570` or `iphone-smoke` already up, unknown sha or base, PR cross-repository, sha not the PR head. It refuses production (the labs API URL) and forks, edits no code, commits, pushes and posts nothing, and never types into the caller's terminal or chat. A detached supervisor then builds debug apps from the sha in `<main checkout>/.cache/smoke/build`, starts its own Metro on 8083 with `EXPO_PUBLIC_HEALTH_SOURCE=fake`, and per device (Android first, then iOS) builds, boots, installs, prepares and runs the Driver probe, after the device boots and the app installs and before the walk; then a confined headless walker walks the cases with the runner's own Maestro; then it finalizes and releases. A stop after Launch returns also releases and writes the result: `verdict: not run — <state>: <reason>` only when there are no walker rows and no lost driver; a lost driver gives `not runnable`, and rows already written give `clean` or `defects` even for a partial walk, so run Audit |
| **Cases check** | `node scripts/smoke/cases.js check <file>`: exit 0 walkable; exit 1 with one `cases: <reason>` line each (a missing `Checks`, `Entry point`, `Preconditions`, numbered `Steps` or `Expected`, or a `Device` word outside the Devices row) |
| **Devices** | `android-small`: AVD Small_Phone, android-36 google_apis_playstore arm64, booted read-only as `emulator-5570`; `iphone-smoke`: simulator iPhone 17, iOS 27.0 (24A434). Tested 2026-12-05 with the runner's own Maestro 2.13.0 (pinned in `scripts/smoke/smoke.sh`, installed in `<main checkout>/.cache/smoke/maestro`, never the host's `~/.maestro`). Case `Device` words: `Android` → `android-small`; `iOS`, `iPhone` → `iphone-smoke`; `phone`, `all` or no `Device` line → both; a token (`android-small`, `iphone-smoke`) → itself; several words may be joined by `,`, `/` or `and`; any other word is refused by the Cases check |
| **Driver probe** | `bash scripts/smoke/smoke.sh probe <run> <token>`: deep link `healthdashboard://visual/today`, accept the iOS "Open in" alert, assert `Welcome back, Luke.` and `Thu 3 Dec`, tap `Scores`, assert `LOWEST FIRST` visible and `Welcome back, Luke.` gone. Exit 0 when the tap opened Scores, 1 when it did not; it prints Maestro's last line |
| **Data** | A scratch database only: the app's data and the simulator keychain are cleared before each install, the fake health source (`EXPO_PUBLIC_HEALTH_SOURCE=fake`) is pinned to 3 Dec 2026, labs use the fake transport (`EXPO_PUBLIC_LABS_API_URL` unset, no `.env*` file at the sha), no sign-in, never real data and never a person's account. A case reaches a state through `healthdashboard://visual/<state>` from `src/shared/visual/scenario.ts`; a state the PR does not add is a `blocked` gap |
| **Wait test** | `[ -e <run>/released ]` |
| **Result** | `<run>/result.md`. Line 1 is the verdict: `verdict: clean`, `verdict: defects <d> (<b> blocking), gaps <g>`, `verdict: not runnable — <token>: <reason>` or `verdict: not run — <state>: <reason>`. Line 2 `build: <sha> · devices <t,t>`. Line 3, only when the driver was lost (a probe failure before or during the walk), `driver lost: <token> — <reason>`. Then rows `\| id \| case \| device \| result \| severity \| evidence \|`: `D<n>` rows are defects, severity `blocking`, `worth-fixing` or `polish`; `G<n>` rows are gaps, result `blocked` or `could not test`, case `AC-<n>` or `SCREEN-<n>`, except a `G9<nn>` gap, case and device `-`, result `malformed row <id>`, which `audit.js finalize` adds for each walker line that starts like a row and does not parse; `P<n>` pass, `S<n>` a listed screen's image and `I<n>` a note are neither. Passed = the case ids with a `P` row and no `D` or `G` row |
| **Evidence** | A row's `evidence` cell is an image path relative to `<run>` (`shots/<flow stem>.png`); the walker's flows are `<run>/maestro/<stem>.yaml` with Maestro's output in `<run>/maestro/<stem>/`. Listed screens: on a `clean` or `defects` run whose Audit exits 0, each `## Screens` pair of a walked device has an image `<run>/screens/SCREEN-<n>-<token>.png`, a `G` row for that screen and device, or both |
| **Audit** | `node scripts/smoke/audit.js check <run> <sha>`: exit 0 clean; 1 a check failed, one `audit: <check>` line each (a cited image missing, a `D` row with no image, a `P` row its `ctl/step.log` does not record as `pass`, a `P` row for a blocked case, a build sha other than `<sha>`, an unreadable walker row, a case with no `P`, `D` or `G` row on a walked device, a listed screen with neither image nor `G` row, no `Android Bundled` or `iOS Bundled` line in `<run>/metro.log`); a `not run` or `not runnable` verdict skips the last three checks; 2 no result |
| **Max minutes** | 60 |
| **Abandon** | `bash scripts/smoke/smoke.sh abandon <run>`: prints `abandon: <run> last state <state>` (or `abandon: no run`), exit 0; kills the run's recorded processes, shuts its devices down, writes the result and releases the lock only when this run holds it. A second or late call changes nothing |
| **Build floor** | `bash scripts/smoke/smoke.sh floor`: exit 0 `floor: ok` when free memory (free + inactive + speculative + purgeable pages from `vm_stat`) is at least 7 GB and no `GradleDaemon`, `GradleWorkerMain`, `KotlinCompileDaemon`, `xcodebuild` or `swift-frontend` is at 20% CPU or more in two samples 3 s apart; else exit 1 with `floor: <reason>` |
| **Lock** | take `bash scripts/smoke/smoke.sh lock take <holder>`, release `bash scripts/smoke/smoke.sh lock release <holder>`; file `/Users/humbertocosta/dev/Projects/health-dashboard/.cache/smoke/lock` (a directory; `holder` inside reads `<holder> <epoch> <pid>`). Launch takes it itself; a stale lock (dead pid, older than Max minutes, no `holder`) is cleared and its run released |
| **Renders** | `android-small` runs `src/` with its `.android.` files and `iphone-smoke` with its `.ios.` files, both on the fake health source. Open PR: `bash -o pipefail -c 'gh pr diff <N> --name-only \| node scripts/smoke/renders.js <sha> <tokens> "$(gh pr view <N> --json baseRefOid --jq .baseRefOid)"'`; before the PR exists: `bash -o pipefail -c 'git diff --name-only <base>...<sha> \| node scripts/smoke/renders.js <sha> <tokens> <base>'`. It prints each file no walked device runs (tests, the real health sources and mappers, another platform's files, `.web.js`, `.web.jsx`, `.web.ts` and `.web.tsx` files, platform-branching `src/` files when one platform walks, an unreadable `src/` file, `app.json` native keys, any path outside `src/`, `assets/` and the app config files) and exits 1 on empty input or an unknown sha or base, clearing no file |

## §23 — Visual verify

| | |
|---|---|
| **Renders** | `bash scripts/visual/render.sh <state>...` from the worktree root. A state is the stem of `.maestro/visual/<state>.yaml` (the `state` column). Never uses a running emulator or a phone. It boots a stopped AVD read-only on its own port (`Pixel_8` first; never `Small_Phone`), or, when none is stopped, creates a `render-*` AVD from the installed `android-34;google_apis_playstore;arm64-v8a` image (never downloads) and deletes it afterwards. It installs the cached debug app for the current `package-lock.json` + `app.json` (`--install <apk>` only fills that cache, shared.md §4) and closes the emulator on success, failure or `INT`/`TERM`/`HUP`; after a hard kill, the next render sweeps the leftovers. On an AVD other than `Pixel_8` it runs `smoke` first as the calibration check; starts its own Metro from the worktree with `EXPO_PUBLIC_HEALTH_SOURCE=fake` on host port `$VISUAL_PORT` (default 8082; run decision: 8082, owner's Metro keeps 8081), clears the app's data and points it at that Metro (`debug_http_host` via `run-as`); sizes the emulator to 390x844 dp at density 320, hides system bars and the cutout (disables any enabled `com.android.internal.emulation.*` overlay, confirms the immersive prompt); runs each flow (deep link `healthdashboard://visual/<state>`, maestro host port = emulator port + 2000); writes `.cache/visual/<state>.png`; stops Metro. Exit: 0 ok · 2 usage, no flow, no APK file to `--install` · 3 no image, no port, create or boot failed · 4 no cached debug app, install failed, or cache write failed · 5 flow failed · 6 size or calibration wrong · 7 Metro did not start (its port busy: §10) · 129/130/143 interrupted. One call renders many states; boot adds up to about 240 s: a foreground call under 600000 ms carries up to 4 states; more run in the background with one blocking wait. A new state = one `scenarios` entry in `src/shared/visual/scenario.ts` and one flow |
| **Size** | Render and design are both 780x1688 (390x844 at 2x), no status or navigation bar on either, so a crop uses the same `x,y,w,h` on both. `@x,y,w,h` only when the design draws the area elsewhere |
| **Compare** | `magick \( "<render>" -crop <w>x<h>+<x>+<y> +repage \) \( "<design or base>" -crop <w>x<h>+<x>+<y> +repage \) -alpha off -metric RMSE -compare -format "%[distortion]\n" info:` prints RMSE on a 0 to 1 scale (0 = identical) |
| **Side by side** | `magick montage \( "<design or base>" -crop <crop> +repage \) \( "<render>" -crop <crop> +repage \) -tile 2x1 -geometry +8+0 -background '#FF00FF' "<out>.png"` (design left, render right) |
| **References** | `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/<Stem>.png`, absolute, outside the repo, so every worktree and a fresh verify worktree read the same file. Where a PNG lacks a loop-drawn SVG label, `<Stem>.dc.html` beside it is the truth |
| **Guard capture** | Before its first code edit, the implementer renders each `G` state in its own worktree and copies it to `<main checkout>/.claude/adw/visual/<slug>/base/<unit>/<state>.png`. A state with no flow at `<BASE>` exits 2: its `G` rows are `no image` |
| **Limits** | `baseline` for `V` and `G` rows: none calibrated |
| **Max rounds** | 3 |
| **Sign-off** | `end of run` |
| **Blind spots** | §6 runs gate 3 on `scripts/**` and `.maestro/**`, `scripts/visual/__tests__` runs `render.sh` against stubbed tools only, and `src/shared/visual/__tests__/scenario.test.ts` only checks that three `.maestro/visual/` flows exist and matches a `tapOn` line in two, running none. Past that, the render is the only live check of `scripts/visual/**` and `.maestro/visual/**`; `.maestro/smoke/**` is run only by the §21 Driver probe, from the checkout that runs Launch, not from the PR sha. A render cannot show real health data, the system permission sheet, iOS, animation, touch, or anything below the first viewport |
