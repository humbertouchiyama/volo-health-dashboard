#!/usr/bin/env bash
# Render visual states on a free emulator. Usage: render.sh <state>... | --boot. Exit codes: build.md §23.
set -uo pipefail

APP=dev.practice.healthdashboard
EMU="$HOME/Library/Android/sdk/emulator/emulator"
MAESTRO="$HOME/.maestro/bin/maestro"
OUT=.cache/visual
LOCKS="$HOME/.cache/healthdashboard-render"
BG=0A0A0C
OVERLAY=com.android.internal.display.cutout.emulation.noCutout
# The Pixel_8 image draws its cutout from this overlay; it has no noCutout overlay.
DEVICE_OVERLAY=com.android.internal.emulation.pixel_8
ANIMS=(window_animation_scale transition_animation_scale animator_duration_scale)
# Own Metro port: the owner's Metro keeps 8081 (run decision).
PORT="${VISUAL_PORT:-8082}"
PREFS="shared_prefs/${APP}_preferences.xml"

S=""
LOCK=""
MPID=""
REVERSED=0
SIZED=0
ANIM_SAVED=0
OVERLAY_ON=0
DEVICE_OVERLAY_OFF=0
IMMERSIVE_SAVED=0
SAVED_IMMERSIVE=""
SAVED_ANIMS=()
PREF_SET=0
HAD_PREFS=0
SAVED_PREFS=""

running() {
  adb devices | awk '/^emulator-[0-9]+[[:space:]]+device$/ {print $1}'
}

avd_of() {
  adb -s "$1" emu avd name 2>/dev/null | head -1 | tr -d '\r'
}

find_serial() {
  local s
  for s in $(running); do
    if [ "$(avd_of "$s")" = "$1" ]; then
      echo "$s"
      return 0
    fi
  done
  return 1
}

has_app() {
  [ -n "$(adb -s "$1" shell pm path "$APP" 2>/dev/null | tr -d '\r')" ]
}

# Free: the launcher is in front and no port is forwarded.
is_free() {
  [ -z "$(adb -s "$1" reverse --list 2>/dev/null | tr -d '[:space:]')" ] &&
    adb -s "$1" shell dumpsys activity activities 2>/dev/null | grep -m1 'ResumedActivity' | grep -qi launcher
}

# One run per AVD; a lock whose owner process is gone is taken over.
lock() {
  local dir="$LOCKS/$1.lock" owner
  mkdir -p "$LOCKS"
  if ! mkdir "$dir" 2>/dev/null; then
    owner="$(cat "$dir/pid" 2>/dev/null)"
    if [ -z "$owner" ] || kill -0 "$owner" 2>/dev/null; then
      return 1
    fi
    rm -rf "$dir"
    mkdir "$dir" 2>/dev/null || return 1
  fi
  echo "$$" >"$dir/pid"
  LOCK="$dir"
}

release() {
  if [ -n "$LOCK" ]; then
    rm -rf "$LOCK"
    LOCK=""
  fi
}

wait_boot() {
  local avd="$1" i
  for ((i = 0; i < 120; i++)); do
    [ -n "$S" ] || S="$(find_serial "$avd")"
    if [ -n "$S" ] && [ "$(adb -s "$S" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
      return 0
    fi
    sleep 2
  done
  echo "render: $avd did not boot" >&2
  exit 3
}

# Picks a free running emulator (one with the app first), else boots a stopped AVD.
boot() {
  local want s avd
  for want in app any; do
    for s in $(running); do
      if [ "$want" = app ] && ! has_app "$s"; then
        continue
      fi
      avd="$(avd_of "$s")"
      if [ -n "$avd" ] && is_free "$s" && lock "$avd"; then
        S="$s"
        wait_boot "$avd"
        return 0
      fi
    done
  done
  for avd in $("$EMU" -list-avds 2>/dev/null); do
    if ! find_serial "$avd" >/dev/null && lock "$avd"; then
      nohup "$EMU" -avd "$avd" -no-snapshot-save -no-boot-anim >/dev/null 2>&1 &
      wait_boot "$avd"
      return 0
    fi
  done
  echo "render: no free emulator" >&2
  exit 3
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

restore() {
  local rc=$? i
  trap - EXIT
  if [ -n "$MPID" ]; then
    kill_tree "$MPID"
  fi
  if [ "$REVERSED" = 1 ]; then
    adb -s "$S" reverse --remove "tcp:$PORT" >/dev/null 2>&1
  fi
  if [ "$SIZED" = 1 ]; then
    adb -s "$S" shell wm size reset
    adb -s "$S" shell wm density reset
  fi
  if [ "$ANIM_SAVED" = 1 ]; then
    for i in "${!ANIMS[@]}"; do
      if [ "${SAVED_ANIMS[$i]}" = "null" ]; then
        adb -s "$S" shell settings delete global "${ANIMS[$i]}" >/dev/null
      else
        adb -s "$S" shell settings put global "${ANIMS[$i]}" "${SAVED_ANIMS[$i]}"
      fi
    done
  fi
  if [ "$OVERLAY_ON" = 1 ]; then
    adb -s "$S" shell cmd overlay disable "$OVERLAY"
  fi
  if [ "$PREF_SET" = 1 ]; then
    adb -s "$S" shell am force-stop "$APP"
    adb -s "$S" shell input keyevent HOME
    if [ "$HAD_PREFS" = 1 ]; then
      printf '%s\n' "$SAVED_PREFS" | write_prefs
    else
      adb -s "$S" shell run-as "$APP" rm -f "$PREFS"
    fi
  fi
  if [ "$DEVICE_OVERLAY_OFF" = 1 ]; then
    adb -s "$S" shell cmd overlay enable "$DEVICE_OVERLAY"
  fi
  if [ "$IMMERSIVE_SAVED" = 1 ]; then
    if [ -z "$SAVED_IMMERSIVE" ] || [ "$SAVED_IMMERSIVE" = "null" ]; then
      adb -s "$S" shell settings delete secure immersive_mode_confirmations >/dev/null
    else
      adb -s "$S" shell settings put secure immersive_mode_confirmations "$SAVED_IMMERSIVE"
    fi
  fi
  release
  exit "$rc"
}

trap release EXIT

if [ "$#" -eq 1 ] && [ "$1" = "--boot" ]; then
  boot
  echo "$S"
  exit 0
fi

if [ "$#" -eq 0 ]; then
  echo "usage: render.sh <state>... | --boot" >&2
  exit 2
fi
for state in "$@"; do
  if [ ! -f ".maestro/visual/$state.yaml" ]; then
    echo "render: no flow .maestro/visual/$state.yaml" >&2
    exit 2
  fi
done

boot

if ! has_app "$S"; then
  echo "render: app not installed on $S — see shared.md §4"
  exit 4
fi

R="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
STAMP="$R/.claude/adw/visual/devbuild.txt"
HASH="$(cat package-lock.json app.json | shasum -a 256 | cut -c1-64)"
if [ "$(cut -d ' ' -f2 "$STAMP" 2>/dev/null)" != "$HASH" ]; then
  echo "render: dev build stale (native inputs changed); renders continue" >&2
fi

mkdir -p "$OUT"
trap restore EXIT

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "render: port $PORT busy (environment fault, shared.md §10)" >&2
  exit 7
fi
CI=1 EXPO_PUBLIC_HEALTH_SOURCE=fake npx expo start --port "$PORT" --clear >"$OUT/metro.log" 2>&1 &
MPID=$!
ready=0
for ((i = 0; i < 90; i++)); do
  if curl -s "localhost:$PORT/status" 2>/dev/null | grep -q 'packager-status:running'; then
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
REVERSED=1

adb -s "$S" shell wm size 780x1688
adb -s "$S" shell wm density 320
SIZED=1
for i in "${!ANIMS[@]}"; do
  SAVED_ANIMS[i]="$(adb -s "$S" shell settings get global "${ANIMS[$i]}" | tr -d '\r')"
done
ANIM_SAVED=1
for a in "${ANIMS[@]}"; do
  adb -s "$S" shell settings put global "$a" 0
done
overlays="$(adb -s "$S" shell cmd overlay list | tr -d '\r')"
if grep -qxF "[ ] $OVERLAY" <<<"$overlays"; then
  adb -s "$S" shell cmd overlay enable "$OVERLAY"
  OVERLAY_ON=1
fi
if grep -qxF "[x] $DEVICE_OVERLAY" <<<"$overlays"; then
  adb -s "$S" shell cmd overlay disable "$DEVICE_OVERLAY"
  DEVICE_OVERLAY_OFF=1
fi
SAVED_IMMERSIVE="$(adb -s "$S" shell settings get secure immersive_mode_confirmations | tr -d '\r')"
IMMERSIVE_SAVED=1
adb -s "$S" shell settings put secure immersive_mode_confirmations confirmed
if adb -s "$S" shell run-as "$APP" test -f "$PREFS"; then
  HAD_PREFS=1
  SAVED_PREFS="$(adb -s "$S" shell run-as "$APP" cat "$PREFS" | tr -d '\r')"
fi
PREF_SET=1

for state in "$@"; do
  if ! point_app_at_metro; then
    echo "render: could not point the app at Metro on port $PORT" >&2
    exit 5
  fi
  if ! "$MAESTRO" --device "$S" test ".maestro/visual/$state.yaml"; then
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
