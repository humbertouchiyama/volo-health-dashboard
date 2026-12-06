#!/usr/bin/env bash
# Render visual states on an emulator this run owns. Usage: render.sh <state>... | --install <apk>.
# Exit codes: build.md §23.
set -uo pipefail

APP=dev.practice.healthdashboard
SDK="$HOME/Library/Android/sdk"
EMU="$SDK/emulator/emulator"
AVDMANAGER="$SDK/cmdline-tools/latest/bin/avdmanager"
IMAGE="system-images;android-34;google_apis_playstore;arm64-v8a"
MAESTRO="$HOME/.maestro/bin/maestro"
OUT=.cache/visual
LOCKS="$HOME/.cache/healthdashboard-render"
RUNS="$LOCKS/runs"
BG=0A0A0C
OVERLAY=com.android.internal.display.cutout.emulation.noCutout
# A device image can draw its cutout from its own overlay (Pixel_8 has no noCutout overlay).
DEVICE_OVERLAY_PREFIX=com.android.internal.emulation.
# The AVD the render size and cutout handling were calibrated on; any other one runs smoke first.
CALIBRATED_AVD=Pixel_8
# The app smoke runner boots this AVD read-only (build.md §21), so a render never boots it.
SMOKE_AVD=Small_Phone
ANIMS=(window_animation_scale transition_animation_scale animator_duration_scale)
# Own Metro port: the owner's Metro keeps 8081 (run decision).
PORT="${VISUAL_PORT:-8082}"
PREFS="shared_prefs/${APP}_preferences.xml"
# Even ports in adb's auto-detect range, without the smoke runner's 5570.
EMU_PORTS=(5572 5574 5576 5578 5580 5582 5584)
ADB_SECONDS="${RENDER_ADB_SECONDS:-10}"
BOOT_SECONDS="${RENDER_BOOT_SECONDS:-240}"

S=""
AVD=""
EPORT=""
EPID=""
REC=""
CPID=""
MPID=""
HELD=()

# Every adb call is time-limited; the install uses `command adb` under child.
adb() { perl -e 'alarm shift; exec @ARGV or exit 127' "$ADB_SECONDS" adb "$@"; }

avd_of() {
  adb -s "$1" emu avd name 2>/dev/null | head -1 | tr -d '\r'
}

# An emulator still starting has a process before adb can name it.
has_process() {
  pgrep -f -- "(-avd |@)$1( |\$)" >/dev/null
}

native_hash() {
  cat package-lock.json app.json | shasum -a 256 | cut -c1-64
}

visual_dir() { echo "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/adw/visual"; }
apk_file() { echo "$(visual_dir)/apk-$(native_hash).apk"; }

# Fills the APK cache of the main checkout; no device is touched.
cache_apk() {
  local out
  [ -f "$1" ] || { echo "render: no APK $1" >&2; exit 2; }
  out="$(apk_file)"
  if ! { mkdir -p "$(dirname "$out")" && printf '*\n' >"$(dirname "$out")/.gitignore" &&
    cp "$1" "$out.$$" && mv -f "$out.$$" "$out"; }; then
    echo "render: could not cache $1" >&2
    exit 4
  fi
  echo "$out"
}

# One run per name (an AVD or a Metro port); a lock whose owner process is gone is taken over.
lock() {
  local dir="$LOCKS/$1.lock" owner
  mkdir -p "$LOCKS"
  if ! mkdir "$dir" 2>/dev/null; then
    owner="$(cat "$dir/pid" 2>/dev/null)"
    if [ -z "$owner" ] || kill -0 "$owner" 2>/dev/null; then
      return 1
    fi
    # Only one run may take over: re-read the owner while holding the takeover directory.
    mkdir "$dir.takeover" 2>/dev/null || return 1
    if [ "$(cat "$dir/pid" 2>/dev/null)" != "$owner" ] || ! { rm -rf "$dir" && mkdir "$dir" 2>/dev/null; }; then
      rmdir "$dir.takeover"
      return 1
    fi
    echo "$$" >"$dir/pid"
    rmdir "$dir.takeover"
  fi
  echo "$$" >"$dir/pid"
  HELD+=("$dir")
}

release() {
  local dir
  for dir in ${HELD[@]+"${HELD[@]}"}; do
    rm -rf "$dir"
  done
  HELD=()
}

release_last() {
  local last=$((${#HELD[@]} - 1))
  rm -rf "${HELD[$last]}"
  unset "HELD[$last]"
}

# Writes stdin to the app's default prefs file (debug APK, so run-as works).
write_prefs() {
  local tmp="/data/local/tmp/visual_prefs.xml"
  adb -s "$S" shell "cat > $tmp" &&
    adb -s "$S" shell "run-as $APP mkdir -p shared_prefs && run-as $APP cp $tmp $PREFS"
  local rc=$?
  adb -s "$S" shell rm -f "$tmp"
  return "$rc"
}

point_app_at_metro() {
  adb -s "$S" shell pm clear "$APP" >/dev/null &&
    printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n    <string name="debug_http_host">localhost:%s</string>\n</map>\n' "$PORT" | write_prefs
}

kill_tree() {
  local child
  for child in $(pgrep -P "$1"); do
    kill_tree "$child"
  done
  kill "$1" 2>/dev/null
}

lstart_of() { LC_ALL=C TZ=UTC ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//'; }
same_process() { [ -n "${1:-}" ] && [ -n "${2:-}" ] && [ "$(lstart_of "$1")" = "$2" ]; }

wait_gone() { # <pid> <start> <tries>
  local i
  for ((i = 0; i < $3; i++)); do
    same_process "$1" "$2" || return 0
    sleep 2
  done
  return 1
}

stop() { # <pid> <start>
  same_process "$1" "$2" || return 0
  kill_tree "$1"
  wait_gone "$1" "$2" 5 || kill -9 "$1" 2>/dev/null
}

# A record is published whole, under a name no other record has.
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

# A live pid is dead only on two readable, different start times.
owner_dead() { # <record>
  local pid="${1##*/}" was now
  pid="${pid%%-*}"
  kill -0 "$pid" 2>/dev/null || return 0
  was="$(cat "$1/owner" 2>/dev/null)"
  now="$(lstart_of "$pid")"
  [ -n "$was" ] && [ -n "$now" ] && [ "$was" != "$now" ]
}

# Launched but never recorded: only our flags on our port count.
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

teardown() { # <record>
  local rec="$1" avd port pid="" start="" p list
  avd="$(cat "$rec/avd" 2>/dev/null)"
  port="$(cat "$rec/port" 2>/dev/null)"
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

# wait is interruptible by a trap, a foreground child is not.
child() {
  "$@" &
  CPID=$!
  record_child "$CPID"
  wait "$CPID"
  local rc=$?
  CPID=""
  return "$rc"
}

cleanup() {
  local rc=$?
  trap - EXIT
  trap '' INT TERM HUP
  [ -n "$CPID" ] && kill_tree "$CPID"
  [ -n "$MPID" ] && kill_tree "$MPID"
  if [ -n "$REC" ] && [ -d "$REC" ]; then
    [ -n "$EPID" ] && [ ! -f "$REC/emu" ] && record_emu "$EPID"
    teardown "$REC"
  fi
  release
  exit "$rc"
}

# A stopped AVD nobody runs, the calibrated one first; never the smoke runner's or another run's.
pick_avd() {
  local all avd
  all="$("$EMU" -list-avds 2>/dev/null | { grep -E "^[A-Za-z0-9._-]+\$" || true; })"
  for avd in $({ grep -x "$CALIBRATED_AVD" <<<"$all"; printf '%s\n' "$all"; } | awk 'NF && !seen[$0]++'); do
    [ "$avd" != "$SMOKE_AVD" ] && [[ "$avd" != render-* ]] && ! has_process "$avd" && lock "$avd" || continue
    AVD="$avd"
    return 0
  done
  return 1
}

pick_port() {
  local p
  for p in "${EMU_PORTS[@]}"; do
    lock "emu-$p" || continue
    if lsof -nP -iTCP:"$p" -iTCP:"$((p + 1))" -sTCP:LISTEN >/dev/null 2>&1; then
      release_last
      continue
    fi
    EPORT="$p"
    S="emulator-$p"
    return 0
  done
  return 1
}

create_avd() {
  echo no | JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home 2>/dev/null)}" "$AVDMANAGER" create avd -n "$AVD" -k "$IMAGE" -d pixel_8 >&2
}

wait_boot() {
  local end=$((SECONDS + BOOT_SECONDS))
  while [ "$SECONDS" -lt "$end" ]; do
    kill -0 "$EPID" 2>/dev/null || return 1
    if [ "$(adb -s "$S" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && [ "$(avd_of "$S")" = "$AVD" ]; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# Boots a stopped AVD read-only, else a new one; recorded before anything is created or launched.
start_emulator() {
  local created=0 ro=()
  if ! pick_avd; then
    if [ ! -d "$SDK/${IMAGE//;//}" ]; then
      echo "render: no stopped AVD and no system image at $SDK/${IMAGE//;//}" >&2
      exit 3
    fi
    AVD="render-$$-$(date +%s)"
    created=1
  fi
  pick_port || { echo "render: no free emulator port" >&2; exit 3; }
  publish_record "$created" || { echo "render: could not write the run record" >&2; exit 3; }
  if [ "$created" = 1 ]; then
    child create_avd || { echo "render: could not create AVD $AVD" >&2; exit 3; }
  else
    ro=(-read-only)
  fi
  nohup "$EMU" -avd "$AVD" -port "$EPORT" -memory 2048 -no-snapshot -no-boot-anim ${ro[@]+"${ro[@]}"} >/dev/null 2>&1 &
  EPID=$!
  record_emu "$EPID"
  wait_boot || { echo "render: $AVD did not boot" >&2; exit 3; }
}

trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if [ "$#" -eq 2 ] && [ "$1" = "--install" ]; then
  cache_apk "$2"
  exit 0
fi

if [ "$#" -eq 0 ] || [[ "$1" == --* ]]; then
  echo "usage: render.sh <state>... | --install <apk>" >&2
  exit 2
fi
for state in "$@"; do
  if [ ! -f ".maestro/visual/$state.yaml" ]; then
    echo "render: no flow .maestro/visual/$state.yaml" >&2
    exit 2
  fi
done

sweep

if [ ! -f "$(apk_file)" ]; then
  echo "render: no cached debug app for this package-lock.json and app.json — see shared.md §4" >&2
  exit 4
fi

# Port first: a render that cannot have Metro must not boot an emulator.
if ! lock "port-$PORT" || lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "render: port $PORT busy (environment fault, shared.md §10)" >&2
  exit 7
fi

start_emulator
# The AVD may carry an app signed elsewhere; it is read-only or this run's own.
adb -s "$S" uninstall "$APP" >/dev/null 2>&1
child command adb -s "$S" install "$(apk_file)" >&2 || { echo "render: install failed on $S" >&2; exit 4; }

if [ "$AVD" != "$CALIBRATED_AVD" ]; then
  echo "render: $AVD is not $CALIBRATED_AVD; smoke runs first to check its calibration" >&2
  set -- smoke "$@"
fi

mkdir -p "$OUT"

CI=1 EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start --port "$PORT" --clear >"$OUT/metro.log" 2>&1 &
MPID=$!
record_child "$MPID"
ready=0
for ((i = 0; i < 90; i++)); do
  if curl -s --max-time 3 "localhost:$PORT/status" 2>/dev/null | grep -q 'packager-status:running'; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" != 1 ]; then
  echo "render: Metro did not start (see $OUT/metro.log)" >&2
  exit 7
fi
adb -s "$S" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null

adb -s "$S" shell wm size 780x1688
adb -s "$S" shell wm density 320
for a in "${ANIMS[@]}"; do
  adb -s "$S" shell settings put global "$a" 0
done
overlays="$(adb -s "$S" shell cmd overlay list | tr -d '\r')"
if grep -qxF "[ ] $OVERLAY" <<<"$overlays"; then
  adb -s "$S" shell cmd overlay enable "$OVERLAY"
fi
for o in $(awk -v p="$DEVICE_OVERLAY_PREFIX" '$1 == "[x]" && index($2, p) == 1 {print $2}' <<<"$overlays"); do
  adb -s "$S" shell cmd overlay disable "$o"
done
adb -s "$S" shell settings put secure immersive_mode_confirmations confirmed

for state in "$@"; do
  if ! point_app_at_metro; then
    echo "render: could not point the app at Metro on port $PORT" >&2
    exit 5
  fi
  if ! child "$MAESTRO" --device "$S" test --driver-host-port "$((EPORT + 2000))" ".maestro/visual/$state.yaml"; then
    echo "render: flow $state failed" >&2
    exit 5
  fi
  png="$OUT/$state.png"
  adb -s "$S" exec-out screencap -p >"$png"
  size="$(magick identify -format '%wx%h' "$png")"
  if [ "$size" != "780x1688" ]; then
    echo "render: $state is $size, not 780x1688" >&2
    exit 6
  fi
  if [ "$state" = "smoke" ]; then
    strips="$(magick "$png" -alpha off \( +clone -crop 780x80+0+0 +repage -format '%k %[hex:p{0,0}] ' -write info: +delete \) -crop 780x80+0+1608 +repage -format '%k %[hex:p{0,0}]\n' info:)"
    if [ "$strips" != "1 $BG 1 $BG" ]; then
      echo "render: smoke calibration wrong: $strips" >&2
      exit 6
    fi
  fi
  echo "render $state → $png"
done
exit 0
