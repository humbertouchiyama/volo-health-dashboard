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

## §23 — Visual verify

| | |
|---|---|
| **Renders** | `bash scripts/visual/render.sh <state>...` from the worktree root. A state is the stem of `.maestro/visual/<state>.yaml` (the `state` column). Uses a free emulator, never a phone: free means the launcher is in front, no `adb reverse` and no lock of another render. A render takes only one with the app: a running one with a current build first, then any running one, then it boots a stopped AVD (current build first, then `Pixel_8`) and stops it again if the app is missing. `--boot` and `--install <apk>` take any free one. On an AVD other than `Pixel_8` it runs `smoke` first as the calibration check; starts its own Metro from the worktree with `EXPO_PUBLIC_HEALTH_SOURCE=fake` on host port `$VISUAL_PORT` (default 8082; run decision: 8082, owner's Metro keeps 8081), clears the app's data and points it at that Metro (`debug_http_host` via `run-as`, restored after); sizes the emulator to 390x844 dp at density 320, hides system bars and the cutout (disables any enabled `com.android.internal.emulation.*` overlay, confirms the immersive prompt); runs each flow (deep link `healthdashboard://visual/<state>`); writes `.cache/visual/<state>.png`; restores the emulator; stops Metro. Exit: 0 ok · 2 usage or no flow · 3 no free emulator or boot failed · 4 app not installed or install failed (shared.md §4) · 5 flow failed · 6 size or calibration wrong · 7 Metro did not start (its port busy: §10). One call renders many states; under 600000 ms for up to 8. Renders use the installed debug APK; a stale-build warning is not a failure. A new state = one `scenarios` entry in `src/shared/visual/scenario.ts` and one flow |
| **Size** | Render and design are both 780x1688 (390x844 at 2x), no status or navigation bar on either, so a crop uses the same `x,y,w,h` on both. `@x,y,w,h` only when the design draws the area elsewhere |
| **Compare** | `magick \( "<render>" -crop <w>x<h>+<x>+<y> +repage \) \( "<design or base>" -crop <w>x<h>+<x>+<y> +repage \) -alpha off -metric RMSE -compare -format "%[distortion]\n" info:` prints RMSE on a 0 to 1 scale (0 = identical) |
| **Side by side** | `magick montage \( "<design or base>" -crop <crop> +repage \) \( "<render>" -crop <crop> +repage \) -tile 2x1 -geometry +8+0 -background '#FF00FF' "<out>.png"` (design left, render right) |
| **References** | `/Users/humbertocosta/.claude/adw-dispatch/designs/volo-v2/png/<Stem>.png`, absolute, outside the repo, so every worktree and a fresh verify worktree read the same file. Where a PNG lacks a loop-drawn SVG label, `<Stem>.dc.html` beside it is the truth |
| **Guard capture** | Before its first code edit, the implementer renders each `G` state in its own worktree and copies it to `<main checkout>/.claude/adw/visual/<slug>/base/<unit>/<state>.png`. A state with no flow at `<BASE>` exits 2: its `G` rows are `no image` |
| **Limits** | `baseline` for `V` and `G` rows: none calibrated |
| **Max rounds** | 3 |
| **Sign-off** | `end of run` |
| **Blind spots** | No §5 gate sees `scripts/visual/**` or `.maestro/**`: the render is their only check. A render cannot show real health data, the system permission sheet, iOS, animation, touch, or anything below the first viewport |
