# iOS adapter for smoke.sh (sourced in a subshell). Device iphone-smoke: simulator of that name, iPhone 17, iOS 27.0.
SIM=iphone-smoke
SIM_TYPE="iPhone 17"
SIM_RUNTIME=com.apple.CoreSimulator.SimRuntime.iOS-27-0
TOKEN=iphone-smoke

plat_name() { echo ios; }

# The UDID of the simulator named iphone-smoke.
plat_id() {
  local u
  u="$("$XCRUN" simctl list devices 2>/dev/null | awk -F'[()]' -v n="    $SIM " 'index($0, n) == 1 {print $2; exit}')"
  [ -n "$u" ] && echo "$u"
}

# Maestro's host port for this device (not 7001, the default every other Maestro uses).
plat_port() { echo 7571; }

plat_up() {
  "$XCRUN" simctl list devices 2>/dev/null | grep -E "^    $SIM \(" | grep -q '(Booted)'
}

plat_build() {
  local b="$1" w p rc
  (cd "$b" && build_env && env -i "${BENV[@]}" "$NPX" expo prebuild --platform ios $CLEAN) || return 1
  w="$(cd "$b/ios" && ls -d *.xcworkspace 2>/dev/null | head -1)"
  [ -n "$w" ] || { echo "ios: no workspace"; return 1; }
  (cd "$b/ios" && build_env && exec env -i "${BENV[@]}" "$XCODEBUILD" -workspace "$w" -scheme "${w%.xcworkspace}" -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath "$H/dd" build) &
  p=$!
  record_pid "$RUN" "$p" xcodebuild
  wait "$p"
  rc=$?
  return "$rc"
}

plat_boot() {
  local u
  plat_up && { echo "ios: $SIM already booted"; return 1; }
  u="$(plat_id)" || u="$("$XCRUN" simctl create "$SIM" "$SIM_TYPE" "$SIM_RUNTIME")" || return 1
  echo "$TOKEN" >>"$RUN/ctl/took"
  "$XCRUN" simctl boot "$u" || return 1
  "$XCRUN" simctl bootstatus "$u" -b >/dev/null
}

app_path() {
  ls -d "$H"/dd/Build/Products/Debug-iphonesimulator/*.app 2>/dev/null | head -1
}

plat_install() {
  local u app exe
  u="$(plat_id)" || return 1
  app="$(app_path)"
  [ -n "$app" ] || { echo "ios: no app"; return 1; }
  "$XCRUN" simctl uninstall "$u" "$APP" >/dev/null 2>&1
  "$XCRUN" simctl keychain "$u" reset || return 1
  "$XCRUN" simctl install "$u" "$app" || return 1
  exe="$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Info.plist" 2>/dev/null)"
  printf '%s %s\n' "$TOKEN" "$(shasum -a 256 "$app/${exe:-missing}" 2>/dev/null | cut -c1-64)" >>"$RUN/build.txt"
  printf '%s tz %s\n' "$TOKEN" "$(date +%Z)" >>"$RUN/build.txt"
}

# The prebuilt React core ignores RCT_METRO_PORT: the port is set at run time.
plat_prepare() {
  local u
  u="$(plat_id)" || return 1
  "$XCRUN" simctl spawn "$u" defaults write "$APP" RCT_jsLocation "localhost:$PORT"
}

plat_shot() {
  local u
  u="$(plat_id)" || return 1
  "$XCRUN" simctl io "$u" screenshot "$1" >/dev/null 2>&1 && [ -s "$1" ]
}

# Shuts the simulator down and stops Maestro's XCTest driver for it.
plat_release() {
  local u p
  u="$(plat_id)" || return 0
  for p in $(pgrep -f "test-without-building.*$u" 2>/dev/null); do
    kill_tree "$p"
  done
  "$XCRUN" simctl shutdown "$u" >/dev/null 2>&1
  return 0
}
