# Android adapter for smoke.sh (sourced in a subshell). Device android-small: AVD Small_Phone on emulator-5570.
AVD=Small_Phone
SERIAL=emulator-5570
TOKEN=android-small

plat_name() { echo android; }

plat_id() { echo "$SERIAL"; }

# Maestro's host port for this device (not 7001, the default every other Maestro uses).
plat_port() { echo 7570; }

plat_up() {
  "$ADB" devices 2>/dev/null | awk '{print $1}' | grep -qx "$SERIAL"
}

plat_build() {
  local b="$1" p rc
  (cd "$b" && build_env && env -i "${BENV[@]}" "$NPX" expo prebuild --platform android --no-install $CLEAN) || return 1
  grep -qx "expo.sqlite.useSQLCipher=true" "$b/android/gradle.properties" || { echo "android: useSQLCipher missing"; return 1; }
  (cd "$b/android" && build_env && exec env -i "${BENV[@]}" ./gradlew --no-daemon :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -Pkotlin.compiler.execution.strategy=in-process) &
  p=$!
  record_pid "$RUN" "$p" gradle
  wait "$p"
  rc=$?
  return "$rc"
}

is_ours() {
  [ "$("$ADB" -s "$SERIAL" emu avd name 2>/dev/null | head -1 | tr -d '\r')" = "$AVD" ]
}

plat_boot() {
  local i booted=0
  plat_up && { echo "android: $SERIAL already up"; return 1; }
  nohup "$EMULATOR" -avd "$AVD" -read-only -port 5570 -memory 2048 -no-snapshot -no-boot-anim >"$RUN/emulator-$TOKEN.log" 2>&1 </dev/null &
  record_pid "$RUN" $! "emulator-$TOKEN"
  echo "$TOKEN" >>"$RUN/ctl/took"
  for ((i = 0; i < ${SMOKE_BOOT_TRIES:-150}; i++)); do
    [ "$("$ADB" -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && { booted=1; break; }
    sleep 2
  done
  is_ours || { echo "android: $SERIAL is not $AVD"; return 1; }
  [ "$booted" = 1 ] || { echo "android: $SERIAL did not finish booting"; return 1; }
}

plat_install() {
  local apk="$1/android/app/build/outputs/apk/debug/app-debug.apk"
  "$ADB" -s "$SERIAL" install -r "$apk" || return 1
  printf '%s %s\n' "$TOKEN" "$(shasum -a 256 "$apk" | cut -c1-64)" >>"$RUN/build.txt"
  printf '%s tz %s\n' "$TOKEN" "$("$ADB" -s "$SERIAL" shell getprop persist.sys.timezone | tr -d '\r')" >>"$RUN/build.txt"
}

# Clears app data and points the debug app at Metro (as render.sh point_app_at_metro).
plat_prepare() {
  local tmp=/data/local/tmp/smoke_prefs.xml prefs="shared_prefs/${APP}_preferences.xml"
  "$ADB" -s "$SERIAL" shell pm clear "$APP" || return 1
  "$ADB" -s "$SERIAL" reverse "tcp:$PORT" "tcp:$PORT" || return 1
  printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n    <string name="debug_http_host">localhost:%s</string>\n</map>\n' "$PORT" |
    "$ADB" -s "$SERIAL" shell "cat > $tmp" || return 1
  "$ADB" -s "$SERIAL" shell "run-as $APP mkdir -p shared_prefs && run-as $APP cp $tmp $prefs" || return 1
  "$ADB" -s "$SERIAL" shell rm -f "$tmp"
}

plat_shot() {
  "$ADB" -s "$SERIAL" exec-out screencap -p >"$1" && [ -s "$1" ]
}

plat_release() {
  local i pid ls
  # Only an emulator that names our AVD is told to stop; ours is also killed by pid below.
  if is_ours; then
    "$ADB" -s "$SERIAL" reverse --remove "tcp:$PORT" >/dev/null 2>&1
    "$ADB" -s "$SERIAL" emu kill >/dev/null 2>&1
    for ((i = 0; i < 30; i++)); do
      plat_up || break
      sleep 2
    done
  fi
  read -r pid ls < <(awk -v l="emulator-$TOKEN" '$NF==l{$NF=""; print}' "$RUN/ctl/pids" 2>/dev/null | tail -1)
  if [ -n "${pid:-}" ] && [ "$(lstart_of "$pid")" = "$(echo "$ls" | sed 's/ $//')" ]; then
    kill_tree "$pid"
  fi
}
