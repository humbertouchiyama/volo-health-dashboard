```yaml
unit: u1
intent: render-own-emulator
depth: D2
packaging: independent
after: []
verify: bash -c '[ -f scripts/visual/__tests__/render.test.js ] && bash -n scripts/visual/render.sh && CI=1 npx jest scripts/visual/__tests__/render.test.js'
merge: hold
```

# Renders run on an emulator they start, close and clean up

## Problem

A screenshot run (`scripts/visual/render.sh`, build.md §23) depends on the emulators the owner happens to have. Observed 2026-12-05: it exited `render: no free emulator` because the only usable AVD, `Pixel_8`, was in use by the owner and `Small_Phone` is reserved for the app smoke runner. Intent: a run never depends on or touches the owner's running emulator; it boots a stopped or new one, installs the debug app, renders, closes it, and deletes it if it created it, also on failure or interrupt.

## Root cause (`scripts/visual/render.sh`)

| Evidence | Effect |
|---|---|
| `:157-174` the first pass of `boot` adopts any running emulator that `is_free` (`:70-77`) accepts | a run clears app data (`:246`) and resizes (`:367-368`) an emulator it does not own |
| `:175-177` only a stopped AVD other than `Small_Phone` is booted; there is no create path; `:200-201` exits 3 | the observed failure: `Pixel_8` running, nothing else to try |
| `:178` boots writable; `:258-304` `restore` has no `emu kill` | a successful run leaves its emulator running, which the next run or the owner then finds |
| `:162-165`, `:223-232` the app must already be on the device; `--install` picks an emulator and writes into it | a fresh emulator can never render, and an install lands on the owner's device |
| `:306`, `:348` traps cover `EXIT` only; maestro runs in the foreground (`:400`) | an interrupt cannot stop a hung flow, and nothing recovers from a hard kill |

## Change

1. **Never adopt.** Delete `running`, `find_serial`, `has_app`, `is_free`, `stamp_file`, `stamp_current`, `avds_by_preference`, `boot`, `free_without_app`, `install_apk`, `restore` and `--boot`. The run's serial is always `emulator-<the port it chose>`. `release_last` stays for the port and sweep locks.
2. **Pick an AVD.** Candidates are `emulator -list-avds`, `Pixel_8` first, never `Small_Phone`, never a `render-*` name (another run's). A candidate is taken only if no process runs it (`has_process`) and its lock is free. It boots `-read-only`.
3. **Else create.** Name `render-<pid>-<epoch>`, package `system-images;android-34;google_apis_playstore;arm64-v8a`, device `pixel_8`. If `$HOME/Library/Android/sdk/system-images/android-34/google_apis_playstore/arm64-v8a` is missing, exit 3 naming it. Never download.
4. **Port.** First of 5572 5574 5576 5578 5580 5582 5584 (even, adb's auto-detect range, not 5570) with lock `emu-<port>` free and nothing listening on `<port>` or `<port>+1`. None: exit 3. Boot flags: `-port <p> -memory 2048 -no-snapshot -no-boot-anim`, plus `-read-only` for an existing AVD. The window stays, as today. Boot fails (exit 3) at a 240 s wall-clock limit, or at once if the emulator process dies. Booted means `sys.boot_completed` is 1 **and** the console on that serial names our AVD.
5. **Ownership record.** `$LOCKS/runs/<pid>-<random>/`, a name never reused, holds `owner` (the script's start time), `avd`, `port`, `created` (marker, only for a created AVD), `emu` (`<pid> <start time>`) and `children` (one such line per `avdmanager create`, `adb install`, maestro and Metro). It is filled in a hidden staging dir and published whole by `mv` before anything is created or launched; `emu` is written by temp file and `mv`. `$!` of the launch is also kept in memory, so `cleanup` records it if a signal arrived first.
6. **Teardown** (one function, used by the run and by the sweep), in order. A recorded pid is signalled only while it has its recorded start time (`kill_tree`, then `kill -9`).
   - Stop the recorded children, so no Metro keeps 8082 and no orphan `create` makes an AVD later.
   - With `emu`: if its pid is still ours **and** `emulator-<port>` names the recorded AVD, `emu kill` and wait up to 60 s; then stop the pid.
   - Without `emu`, existing AVD (killed between launch and record): stop each process `pgrep` finds for that AVD whose command line also has `-port <recorded port>` and `-read-only`; skip this if another record with a live owner holds that port.
   - A created AVD (marker and `render-` prefix, both): stop any process running that unique name, then `avdmanager delete avd`. Capture `emulator -list-avds` first; if it fails or still lists the name, keep the record for the next sweep and say so. An existing AVD is never deleted.
7. **Interrupt and time limits.** `cleanup` runs on `EXIT`; `INT`, `TERM`, `HUP` exit 130, 143, 129 into it. Bash defers a trap during a foreground child, so `avdmanager create`, `adb install` and maestro run in the background under `wait`, and every other `adb` call is killed after 10 s. `cleanup` kills the child and Metro, tears down, releases locks. `RENDER_ADB_SECONDS` and `RENDER_BOOT_SECONDS` override 10 and 240, for tests only.
8. **Sweep.** A render (after its usage checks, before its port check) tears down every published record whose owner is dead, under a `sweep-<record>` lock. Dead means the pid in the record's name is gone, or it is alive and both the `owner` file and `ps` give a start time and they differ. A live pid that cannot be judged is left alone. Start times are always read under `LC_ALL=C TZ=UTC`. A `SIGKILL` skips cleanup; the next render's sweep is the only recovery.
9. **APK cache.** `<main checkout>/.claude/adw/visual/apk-<native_hash>.apk`. `--install <apk>` only copies there (temp file, then `mv`), prints the path, touches no device. A render with no file for the current `package-lock.json` + `app.json` exits 4 **before** booting. After boot it runs `adb uninstall` (failure ignored; the AVD may carry an app signed elsewhere; read-only or run-owned, so nothing of the owner's is lost) then `adb install`; failure exits 4.
10. **No device restore.** The emulator is discarded (read-only) or deleted (created), so the saved-state variables, the restoring half of `restore` and the prefs backup go. The setup commands (size, density, animations, overlays, immersive prompt, reverse, prefs) stay.
11. **Maestro port.** `--driver-host-port <emulator port + 2000>` (7572 to 7584): not the default 7001 another Maestro may hold, not the smoke runner's 7570.
12. **Calibration** is unchanged: any AVD other than `Pixel_8`, including a created one, runs `smoke` first (`:342-345`).

Exit codes: 0 ok · 2 usage, no flow, no APK file to `--install` · 3 no image, no port, create or boot failed · 4 no cached debug app, install failed, or cache write failed · 5 flow failed · 6 size or calibration wrong · 7 Metro did not start · 129/130/143 interrupted.

## Acceptance criteria

- **AC 1** With another emulator running `Pixel_8`, a render sends no `adb` command to any serial but its own, never runs `adb devices`, and does not boot `Pixel_8`.
- **AC 2** With `Pixel_8` stopped, it boots `Pixel_8` with `-read-only` on a port from §Change 4, renders, ends with that emulator process gone, and does not call `avdmanager delete`.
- **AC 3** `Small_Phone` is never booted, even when it is the only stopped AVD.
- **AC 4** With no usable stopped AVD, it creates a `render-*` AVD from the stated image and device, runs `smoke` first, and ends with the emulator gone and that AVD deleted.
- **AC 5** Missing system image: exit 3, message names it, no `avdmanager` call, no download.
- **AC 6** No cached APK for the current native hash: exit 4, no emulator launched, no AVD created.
- **AC 7** `--install <apk>` writes the cache file and calls neither `adb` nor `emulator`. `--boot` prints usage and exits 2.
- **AC 8** A failing flow (exit 5), a failing install (exit 4) and a boot that never completes (exit 3) each leave no emulator process, created AVD, record or lock.
- **AC 9** `SIGTERM` sent to the script alone while maestro hangs: exit 143 within 15 s; maestro, emulator, created AVD, record and locks are gone.
- **AC 10** A record with a dead owner is swept by the next render (emulator closed, created AVD deleted); a record with a live owner is untouched.
- **AC 11** A record whose emulator pid has another start time: that pid is not signalled and no `emu kill` is sent; a created AVD is still deleted.
- **AC 12** maestro is called with `--driver-host-port` equal to the emulator port plus 2000.
- **AC 13** After whitespace is collapsed, each place has every present string and no absent one:

| Place | Present | Absent |
|---|---|---|
| build.md `## §23` | `Never uses a running emulator or a phone` · `only fills that cache` · `maestro host port = emulator port + 2000` · `129/130/143 interrupted` · `against stubbed tools only` | `--boot` · `free emulator` · `free means` · `stale-build warning` · `restores the emulator` · `restored after` · `but no test there reads` |
| shared.md `## §4` | `No device is needed` · `-PreactNativeArchitectures=arm64-v8a` · `render.sh --install` | `--boot` · `free emulator` · `ro.product.cpu.abi` · `stamp` |
| shared.md `## §18` | `apk-<native hash>.apk` · `healthdashboard-render/runs` · `` `render-*` AVD `` | `devbuild-<avd>.txt` |
| README.md | `starts its own Android emulator` · `cached debug build` | `free Android emulator` |

- **AC 14** A record whose owner pid is alive is left untouched when its `owner` file is missing or empty, or when `ps` prints nothing for that pid.
- **AC 15** `SIGTERM` during a boot that has not completed: exit 143, no emulator, record or lock. A dead-owner record with no `emu` file: the next render stops the `pgrep`-named process carrying `-avd`, the recorded `-port` and `-read-only`; one lacking either flag value, or one whose port a live record holds, is not signalled.
- **AC 16** After `SIGKILL` of the script while maestro hangs, the next render stops the recorded maestro and Metro processes. After `SIGKILL` while `avdmanager create` hangs, it stops that child and no `render-*` AVD or record remains. A `children` line with another start time is not signalled.
- **AC 17** A record directory is named `<script pid>-<8 random characters>`, and its `owner`, `avd` and `port` exist by the time `avdmanager create` or the emulator runs.
- **AC 18** When `emulator -list-avds` fails during teardown of a created AVD, the record is kept.
- **AC 19** With `getprop` hanging: the run exits 3 within the boot limit plus one adb limit and leaves nothing; `SIGTERM` during the hang exits 143 within 15 s and leaves nothing.
- **AC 20** Guards: no `emu kill` when `emulator-<port>` names another AVD; no `avdmanager delete` for a record with the marker but no `render-` name, or the name but no marker; when delete fails the record is kept, and the next render deletes it with exactly one `delete` call and removes the record; a created AVD's process known only through `pgrep` is stopped.
- **AC 21** A live run's record and emulator, written under one `TZ`/`LANG`, are untouched by a second render run under another.

Visual scope: none — shell tooling, its test and profile text; no `src/` file, state or flow changes.

## Not covered by the gate

The jest test stubs every tool, so it checks lifecycle and command logic only. Real AVD creation, read-only boot, install, interrupt, the emulator keeping `-avd`, `-port` and `-read-only` in its `ps` command line (§Change 6), and a created AVD's calibration need one live render; report it as run or as a declared skip. The first render after merge needs a debug build, since no APK is cached. While a run holds a stopped AVD read-only, the owner may be unable to start that AVD. PR #56 edits `is_free` and the §23 Renders row; this unit removes `is_free`, so the second of the two to merge conflicts, and #56 is then unnecessary. `.claude/**` is merge-protected.

## Implementation

> **Executed by:** /adw:build §3.1 implementer.

The verify command needs no config change: jest's default `testMatch` picks up `scripts/visual/__tests__/render.test.js` as it already does `scripts/smoke/__tests__/` (`CI=1 npx jest --listTests scripts/` lists those). Start the file with `/** @jest-environment node */`. All paths below are relative to the worktree root.

| # | File | Change | Command and expected result |
|---|---|---|---|
| 1 | `scripts/visual/__tests__/render.test.js` (new) | Harness (below) plus the AC 2 test | verify command: FAIL (today boots writable, no `-port`) |
| 2 | same | Tests for AC 1 and 3 to 21, at least one `it` per AC (`it.each` where an AC lists cases) | `CI=1 npx jest scripts/visual/__tests__/render.test.js`: FAIL |
| 3 | `scripts/visual/render.sh` | Header, constants, APK cache, `--install` (§Change 1, 9; snippet A) | same: AC 6, 7 pass |
| 4 | same | Bounded adb, record, teardown, sweep, cleanup, traps (§Change 5 to 8; snippet B) | `bash -n scripts/visual/render.sh`: exit 0 |
| 5 | same | Start emulator and main flow (§Change 2 to 4, 10 to 12; snippet C) | verify command: only AC 13 fails |
| 6 | `.claude/adw/profile/build.md` §23 | Renders and Blind spots rows (text D) | AC 13 test: the build.md case passes |
| 7 | `.claude/adw/profile/shared.md` §4, §18 | Text E | AC 13 test: the shared.md cases pass |
| 8 | `README.md:28-29` | Text F | verify command: PASS, all tests |
| 9 | all | Gate 3 | `CI=1 npx jest`: PASS; the file count includes the new file |
| 10 | live | Text E build command, then `bash scripts/visual/render.sh smoke` in the background, one blocking wait; while it runs, `pgrep -fl -- '-read-only'` or `'-avd render-'` shows the §Change 4 flags. Never touch a running emulator | exit 0; `$HOME/.cache/healthdashboard-render/runs` empty after. If it cannot run, declare the skip |
| 11 | commit | `git add scripts/visual .claude/adw/profile README.md` then commit `[adw render-own-emulator u1] Renders run on their own emulator` | clean tree |

### Harness (rows 1, 2)

Per test, a temp dir `T` with: `T/repo` (`git init`; `package-lock.json`, `app.json`, `.maestro/visual/today.yaml`, `smoke.yaml`); `T/home` holding stubs at `Library/Android/sdk/emulator/emulator`, `Library/Android/sdk/cmdline-tools/latest/bin/avdmanager`, `.maestro/bin/maestro`, and the system-image directory; `T/bin` stubs `adb npx curl lsof pgrep ps magick sleep`. Run `bash <render.sh>` with `cwd: T/repo`, `env: { HOME: T/home, PATH: T/bin:/usr/bin:/bin }`. Every stub appends `<tool> <argv>` to `T/calls.log`. Follow `makeStubs` in `scripts/smoke/__tests__/runner.test.js`. `afterEach` kills every pid the stubs or the test recorded.

| Stub | Behaviour |
|---|---|
| emulator | `-list-avds` prints `T/avds` (exit 1 when `T/list.mode` is `fail`); else write `$$ <avd>` to `T/emu/<port>` and `exec /bin/sleep 600` |
| adb | `emu avd name`: the AVD in `T/emu/<port>` if its pid lives; `emu kill`: kill it; `getprop sys.boot_completed`: `T/boot.mode`, default 1, `hang` = `exec /bin/sleep 600`; `install`: fails when `T/install.mode` is `fail`; `exec-out screencap`: bytes; else exit 0 |
| avdmanager | `create` appends the `-n` name to `T/avds` (`T/create.mode` `hang`: record `$$`, sleep instead); `delete` removes it (`T/delete.mode` `fail`: exit 1, keep it) |
| maestro | `T/flow.mode`: `pass`, `fail`, or `hang` (`exec /bin/sleep 600`, recording `$$`) |
| pgrep | `-f`: exit 0 for names in `T/busy`; print `T/found/<name>` pids if present; else exit 1. Other forms: `exec /usr/bin/pgrep "$@"` |
| ps | nothing for pids listed in `T/ps.empty`; else `exec /bin/ps "$@"` |
| npx / curl / magick | record `$$`, `exec /bin/sleep 600` / print `packager-status:running` / `identify` prints `780x1688`, the strips call prints `1 0A0A0C 1 0A0A0C` |
| lsof / sleep | exit 1 / `exec /bin/sleep 0.05` |

Seed the APK with `render.sh --install T/fake.apk`. Interrupt tests use async `spawn`, wait for the call line (for `SIGKILL` cases also its `children` line), then `child.kill(...)` and await `exit` (a surviving stub may hold the pipes). Set `RENDER_ADB_SECONDS=2` and a short `RENDER_BOOT_SECONDS` where a case waits on them. Hand-written records go around a spawned `/bin/sleep`, with start times read by the same command as `lstart_of`; a controlled `pgrep` pid is `/bin/bash -c '/bin/sleep 600; :' fake -avd Pixel_8 -port 5572 -read-only`. AC 21 starts one render with `flow.mode` `hang`, then a second with `flow.mode` `pass`, another `VISUAL_PORT`, `TZ` and `LANG`. AC 13 reads the real files from the repo root, one case per file.

### Snippet A: constants and cache

Keep `APP OUT LOCKS BG OVERLAY DEVICE_OVERLAY_PREFIX CALIBRATED_AVD SMOKE_AVD ANIMS PORT PREFS`, `avd_of has_process native_hash lock release release_last kill_tree write_prefs point_app_at_metro`. State is `S AVD EPORT EPID REC CPID MPID HELD`. Header usage becomes `render.sh <state>... | --install <apk>`.

```bash
SDK="$HOME/Library/Android/sdk"
AVDMANAGER="$SDK/cmdline-tools/latest/bin/avdmanager"
IMAGE="system-images;android-34;google_apis_playstore;arm64-v8a"
EMU_PORTS=(5572 5574 5576 5578 5580 5582 5584)
RUNS="$LOCKS/runs"
ADB_SECONDS="${RENDER_ADB_SECONDS:-10}"
BOOT_SECONDS="${RENDER_BOOT_SECONDS:-240}"
# Spec §Change 7: every adb call is time-limited; the install uses `command adb` under child.
adb() { perl -e 'alarm shift; exec @ARGV or exit 127' "$ADB_SECONDS" adb "$@"; }
visual_dir() { echo "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/adw/visual"; }
apk_file() { echo "$(visual_dir)/apk-$(native_hash).apk"; }
cache_apk() {
  local out
  [ -f "$1" ] || { echo "render: no APK $1" >&2; exit 2; }
  out="$(apk_file)"
  mkdir -p "$(dirname "$out")" && printf '*\n' >"$(dirname "$out")/.gitignore" &&
    cp "$1" "$out.$$" && mv -f "$out.$$" "$out" || exit 4
  echo "$out"
}
```

### Snippet B: ownership and interrupt

```bash
lstart_of() { LC_ALL=C TZ=UTC ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//'; }
same_process() { [ -n "${1:-}" ] && [ -n "${2:-}" ] && [ "$(lstart_of "$1")" = "$2" ]; }
wait_gone() { # <pid> <start> <tries>
  local i
  for ((i = 0; i < $3; i++)); do same_process "$1" "$2" || return 0; sleep 2; done
  return 1
}
stop() { # <pid> <start>
  same_process "$1" "$2" || return 0
  kill_tree "$1"
  wait_gone "$1" "$2" 5 || kill -9 "$1" 2>/dev/null
}
# Spec §Change 5: published whole, under a name no other record has.
publish_record() { # <created: 0|1>
  local tmp start
  start="$(lstart_of $$)"
  [ -n "$start" ] && mkdir -p "$RUNS" && tmp="$(mktemp -d "$RUNS/.new.XXXXXXXX")" || return 1
  echo "$start" >"$tmp/owner" && echo "$AVD" >"$tmp/avd" && echo "$EPORT" >"$tmp/port" || return 1
  if [ "$1" = 1 ]; then : >"$tmp/created" || return 1; fi
  [ ! -e "$RUNS/$$-${tmp##*.}" ] && mv "$tmp" "$RUNS/$$-${tmp##*.}" && REC="$RUNS/$$-${tmp##*.}"
}
record_emu() { printf '%s %s\n' "$1" "$(lstart_of "$1")" >"$REC/emu.tmp" && mv -f "$REC/emu.tmp" "$REC/emu"; }
record_child() { [ -z "$REC" ] || printf '%s %s\n' "$1" "$(lstart_of "$1")" >>"$REC/children"; }
# Spec §Change 8: a live pid is dead only on two readable, different start times.
owner_dead() { # <record>
  local pid="${1##*/}" was now
  pid="${pid%%-*}"
  kill -0 "$pid" 2>/dev/null || return 0
  was="$(cat "$1/owner" 2>/dev/null)"
  now="$(lstart_of "$pid")"
  [ -n "$was" ] && [ -n "$now" ] && [ "$was" != "$now" ]
}
# Spec §Change 6: launched but never recorded; only our flags on our port count.
stop_unrecorded() { # <record> <avd> <port>
  local other p cmd
  for other in "$RUNS"/*; do
    [ "$other" != "$1" ] && [ "$(cat "$other/port" 2>/dev/null)" = "$3" ] && ! owner_dead "$other" && return 0
  done
  for p in $(pgrep -f -- "(-avd |@)$2( |\$)"); do
    cmd=" $(ps -ww -o command= -p "$p") "
    [[ "$cmd" == *" -port $3 "* && "$cmd" == *" -read-only "* ]] && stop "$p" "$(lstart_of "$p")"
  done
}
teardown() { # <record>, spec §Change 6
  local rec="$1" avd port pid="" start="" p list
  avd="$(cat "$rec/avd" 2>/dev/null)"; port="$(cat "$rec/port" 2>/dev/null)"
  if [ -f "$rec/children" ]; then
    while read -r pid start; do stop "$pid" "$start"; done <"$rec/children"
  fi
  pid="" start=""
  if [ -f "$rec/emu" ]; then
    read -r pid start <"$rec/emu"
    if same_process "$pid" "$start" && [ "$(avd_of "emulator-$port")" = "$avd" ]; then
      adb -s "emulator-$port" emu kill >/dev/null 2>&1
      wait_gone "$pid" "$start" 30
    fi
    stop "$pid" "$start"
  elif [ ! -e "$rec/created" ] && [ -n "$avd" ] && [ -n "$port" ]; then
    stop_unrecorded "$rec" "$avd" "$port"
  fi
  if [ -e "$rec/created" ] && [[ "$avd" == render-* ]]; then
    for p in $(pgrep -f -- "(-avd |@)$avd( |\$)"); do stop "$p" "$(lstart_of "$p")"; done
    "$AVDMANAGER" delete avd -n "$avd" >/dev/null 2>&1
    # Captured first: under pipefail a pipe into grep -q can read as "not listed".
    if ! list="$("$EMU" -list-avds 2>/dev/null)" || grep -qx "$avd" <<<"$list"; then
      echo "render: could not delete AVD $avd; the next render retries" >&2
      return 1
    fi
  fi
  rm -rf "$rec"
}
sweep() {
  local rec
  for rec in "$RUNS"/*; do
    [ -d "$rec" ] && owner_dead "$rec" && lock "sweep-${rec##*/}" || continue
    teardown "$rec"
    release_last
  done
}
# Spec §Change 7: wait is interruptible, a foreground child is not.
child() {
  "$@" &
  CPID=$!
  record_child "$CPID"
  wait "$CPID"; local rc=$?
  CPID=""
  return "$rc"
}
cleanup() {
  local rc=$?
  trap - EXIT; trap '' INT TERM HUP
  [ -n "$CPID" ] && kill_tree "$CPID"
  [ -n "$MPID" ] && kill_tree "$MPID"
  if [ -n "$REC" ] && [ -d "$REC" ]; then
    [ -n "$EPID" ] && [ ! -f "$REC/emu" ] && record_emu "$EPID"
    teardown "$REC"
  fi
  release
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 143' TERM
```

### Snippet C: start and main flow

`start_emulator`, in this order, each failure `exit 3` with a `render:` message:

1. `AVD` = first of `{ grep -x "$CALIBRATED_AVD"; all; }` (deduplicated) that is not `$SMOKE_AVD`, not `render-*`, not `has_process`, and `lock "$AVD"` succeeds.
2. None: require `-d "$SDK/${IMAGE//;//}"`; `AVD="render-$$-$(date +%s)"`; mark `created`.
3. `EPORT` per §Change 4: `lock "emu-$p"`, then `lsof -nP -iTCP:$p -iTCP:$((p + 1)) -sTCP:LISTEN`; if it finds a listener, `release_last` and try the next. `S="emulator-$EPORT"`.
4. `publish_record 1` for a created AVD, else `publish_record 0`.
5. If created: `child create_avd`, where `create_avd` is `echo no | JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home 2>/dev/null)}" "$AVDMANAGER" create avd -n "$AVD" -k "$IMAGE" -d pixel_8 >&2`.
6. `nohup "$EMU" -avd "$AVD" -port "$EPORT" -memory 2048 -no-snapshot -no-boot-anim ${ro[@]+"${ro[@]}"} >/dev/null 2>&1 &` with `ro=(-read-only)` unless created; then at once `EPID=$!; record_emu "$EPID"`.
7. `wait_boot`: poll every 2 s until `SECONDS` passes its start plus `BOOT_SECONDS`; return 1 as soon as `kill -0 "$EPID"` fails; succeed on `sys.boot_completed` = 1 and `avd_of "$S"` = `$AVD`.

Main, replacing `:306-420` setup:

1. `--install <apk>`: `cache_apk "$2"; exit 0`. No arguments, or a first argument starting `--`: usage, exit 2. Flow-file check as today.
2. `sweep`. Then `[ -f "$(apk_file)" ]` or `render: no cached debug app for this package-lock.json and app.json — see shared.md §4`, exit 4.
3. Metro port lock and check as `:330-334`.
4. `start_emulator`; `adb -s "$S" uninstall "$APP" >/dev/null 2>&1`; `child command adb -s "$S" install "$(apk_file)" >&2 || exit 4`.
5. Calibration check, Metro (`record_child "$MPID"` right after `MPID=$!`), reverse, size, animations, overlays and immersive setting as today, without the `SAVED_*`, `*_SAVED`, `*_ON`, `REVERSED`, `SIZED` bookkeeping or the prefs read.
6. Flow loop as today, with `child "$MAESTRO" --device "$S" test --driver-host-port "$((EPORT + 2000))" ".maestro/visual/$state.yaml"`.

### Text D: build.md §23

In **Renders**, replace the text from "Uses a free emulator" through "`--boot` and `--install <apk>` take any free one." with:

> Never uses a running emulator or a phone. It boots a stopped AVD read-only on its own port (`Pixel_8` first; never `Small_Phone`), or, when none is stopped, creates a `render-*` AVD from the installed `android-34;google_apis_playstore;arm64-v8a` image (never downloads) and deletes it afterwards. It installs the cached debug app for the current `package-lock.json` + `app.json` (`--install <apk>` only fills that cache, shared.md §4) and closes the emulator on success, failure or `INT`/`TERM`/`HUP`; after a hard kill, the next render sweeps the leftovers.

In the same row: drop "(`debug_http_host` via `run-as`, restored after)"'s "restored after" and "restores the emulator;"; add "maestro host port = emulator port + 2000" after "runs each flow (...)"; replace the exit list with the one under §Change; replace "under 600000 ms for up to 8. Renders use the installed debug APK; a stale-build warning is not a failure." with "boot adds up to about 240 s: a foreground call under 600000 ms carries up to 4 states; more run in the background with one blocking wait." In **Blind spots**, replace "but no test there reads `scripts/visual/**`, and" with "`scripts/visual/__tests__` runs `render.sh` against stubbed tools only, and", and "the render is the only check of `scripts/visual/**`" with "the render is the only live check of `scripts/visual/**`".

### Text E: shared.md

§4 **Debug app build** becomes:

> **Debug app build.** From the worktree root, after its gates pass, in the background with one blocking wait. No device is needed. `render.sh --install` caches the APK in the main checkout for this `package-lock.json` + `app.json`; each render installs it on its own emulator (build.md §23):
>
> `npx expo prebuild --platform android --no-install && grep -qx "expo.sqlite.useSQLCipher=true" android/gradle.properties && ( cd android && ./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a ) && bash scripts/visual/render.sh --install android/app/build/outputs/apk/debug/app-debug.apk`

§18: replace `` `devbuild-<avd>.txt` `` with `` `apk-<native hash>.apk` ``, and add:

> - `$HOME/.cache/healthdashboard-render/runs/` (one record per render emulator: owner, AVD, port, pids) and any leftover `render-*` AVD it names: the next render sweeps those whose owner is dead. Cleanup removes neither.

### Text F: README.md

> Screen renders: `bash scripts/visual/render.sh <state>` (starts its own Android emulator; needs the cached debug build from `.claude/adw/profile/shared.md` §4, Maestro and ImageMagick).
