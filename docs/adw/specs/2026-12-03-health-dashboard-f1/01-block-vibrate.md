```yaml
unit: u1
intent: health-dashboard-f1
depth: D2
packaging: independent / PR 1
after: []
verify: bash -c 'set -o pipefail; npx expo config --type introspect --json | node -e "let s=String();process.stdin.on(\"data\",d=>s+=d).on(\"end\",()=>{const c=JSON.parse(s);const n=\"android.permission.VIBRATE\";const v=c._internal.modResults.android.manifest.manifest[\"uses-permission\"].map(p=>Object.values(p)[0]).filter(a=>a[\"android:name\"]===n);process.exit(c.android.blockedPermissions.includes(n)&&!c.android.permissions.includes(n)&&v.length===1&&v[0][\"tools:node\"]===\"remove\"?0:1)})"'
merge: hold
```

# u1 — Block `android.permission.VIBRATE`

## Problem

The Android app requests `android.permission.VIBRATE` and nothing uses it. `.claude/adw/profile/review.md`
§15 classes "a permission requested that the feature does not use" as Blocking.

## Root cause and evidence (re-checked 2026-12-03)

- Expo's template main manifest lists `VIBRATE` among its "OPTIONAL PERMISSIONS"
  (`node_modules/expo/template.tgz`; mirrored in
  `node_modules/@expo/config-plugins/build/plugins/withAndroidBaseMods.js:60`).
- `expo.android.permissions` only adds permissions. Removing a template one needs
  `blockedPermissions`, which emits `tools:node="remove"`
  (<https://docs.expo.dev/versions/v58.0.0/config/app/>). PR #8 blocked both storage permissions and
  `SYSTEM_ALERT_WINDOW`, not `VIBRATE`.
- `npx expo config --type introspect --json`: `VIBRATE` is requested with no `tools:node`.
- No match for `vibrat|haptic` in `src/`. No `AndroidManifest.xml` in `node_modules` declares
  `VIBRATE`. The only native vibrator calls found are in React Native's `VibrationModule.kt`, which
  serves the JS `Vibration` API.
- `INTERNET` is also requested. It is not a finding and stays.

## Change

Append `"android.permission.VIBRATE"` to `expo.android.blockedPermissions` in `app.json` (line 27).
No other file changes.

## Acceptance criteria

- AC 1: the `verify:` command exits 0: `VIBRATE` is in `blockedPermissions`, not in `permissions`,
  and its one generated manifest entry has `tools:node="remove"`. It exits 1 before the change.
- AC 2: the other blocked permissions, the three health permissions and `allowBackup` are unchanged:

  ```bash
  node -e 'const a=require("./app.json").expo.android,p="android.permission.";const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y.map(n=>p+n));process.exit(a.allowBackup===false&&eq(a.permissions,["health.READ_STEPS","health.READ_HEART_RATE","health.READ_SLEEP"])&&eq(a.blockedPermissions,["READ_EXTERNAL_STORAGE","WRITE_EXTERNAL_STORAGE","SYSTEM_ALERT_WINDOW","VIBRATE"])?0:1)'
  ```

- AC 3: gates 1 to 5 of `.claude/adw/profile/build.md` §5 pass (§6: `app.json` changed). A network
  failure or an unrelated Expo patch notice from `expo-doctor` is not caused by this unit; handle the
  network case per `shared.md` §10 and report either.

## Not gated (owner, on the phone)

The gate reads Expo's generated manifest settings, not the built APK. The local `android/` folder is
stale, so in the main checkout run `npx expo prebuild --platform android --clean`, rebuild, and check
that the app runs without `VIBRATE`.

## Implementation

> **Executed by:** /adw:build §3.1 implementer.

All commands run at the worktree root.

| # | File | Exact change | Command and expected result |
|---|---|---|---|
| 1 | none | Provision | `npm ci` exits 0 |
| 2 | none | Reproduce | run the `verify:` command: exit 1 |
| 3 | `app.json` | in `expo.android.blockedPermissions`, replace `"android.permission.SYSTEM_ALERT_WINDOW"]` with `"android.permission.SYSTEM_ALERT_WINDOW", "android.permission.VIBRATE"]` | run the `verify:` command: exit 0 |
| 4 | none | Check the rest of the block | run the AC 2 command: exit 0 |
| 5 | none | Gates 1 to 3 | `npx tsc --noEmit`, `npx expo lint`, `CI=1 npx jest`: each exits 0 |
| 6 | none | Gate 4, then clean up | `npx expo export --platform android --output-dir "$PWD/.cache/export"` exits 0; `rm -rf "$PWD/.cache/export"` |
| 7 | none | Gate 5 | `npx expo-doctor`: see AC 3 |
| 8 | `app.json` | Commit | `git add app.json && git commit -m "fix: block unused VIBRATE permission"` |
