#!/usr/bin/env bash
# App smoke runner (build.md §21). Usage: smoke.sh launch|lock|floor|probe|step|shot|abandon|walker-cmd ...
set -uo pipefail

MAX_MINUTES=60
FLOOR_GB=7
APP=dev.practice.healthdashboard
PORT=8083
TOKENS="android-small iphone-smoke"

SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
R="$(cd "$SELF/../.." && pwd)"
ADB="${SMOKE_ADB:-$HOME/Library/Android/sdk/platform-tools/adb}"
EMULATOR="${SMOKE_EMULATOR:-$HOME/Library/Android/sdk/emulator/emulator}"
XCRUN="${SMOKE_XCRUN:-/usr/bin/xcrun}"
MAESTRO_VERSION=2.13.0
MAESTRO_SHA256=ccc536679ed35e3a84b7e9e5c364f2371204c291fb331fec8c00e3e496dda5ff
XCODEBUILD="${SMOKE_XCODEBUILD:-/usr/bin/xcodebuild}"
CLAUDE="${SMOKE_CLAUDE:-$(command -v claude || echo "$HOME/.local/bin/claude")}"
NODE="$(command -v node)"
NPM="$(command -v npm)"
NPX="$(command -v npx)"

main_checkout() {
  if [ -n "${SMOKE_MAIN:-}" ]; then
    echo "$SMOKE_MAIN"
  else
    dirname "$(git -C "$R" rev-parse --path-format=absolute --git-common-dir)"
  fi
}
MAIN="$(main_checkout)"
H="${SMOKE_HOME:-$MAIN/.cache/smoke}"
# The runner's own Maestro and its private user.home; the host's ~/.maestro is never used.
MX="$H/maestro"
MAESTRO="${SMOKE_MAESTRO:-$MX/cli-$MAESTRO_VERSION/maestro/bin/maestro}"

now() { date +%s; }
log() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$*"; }

# Directories of the tools a confined child may run, after the system ones.
safe_path() {
  local p="/usr/bin:/bin:/usr/sbin:/sbin" c d
  for c in "$NODE" "$CLAUDE" "$@"; do
    [ -n "$c" ] || continue
    d="$(dirname "$c")"
    case ":$p:" in *":$d:"*) ;; *) p="$p:$d" ;; esac
  done
  echo "$p"
}

# Sets WENV, an array: a value may hold a space.
walker_env() {
  WENV=(HOME="$HOME" USER="${USER:-}" LOGNAME="${LOGNAME:-}" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-en_US.UTF-8}" PATH="$(safe_path)")
}

# Sets BENV. Builds also need npx, CocoaPods and its Ruby.
build_env() {
  local extra=() c
  for c in pod ruby; do
    c="$(command -v "$c" 2>/dev/null)" && extra+=("$c")
  done
  walker_env
  BENV=("${WENV[@]}" PATH="$(safe_path "$NPX" ${extra[@]+"${extra[@]}"})" \
    ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" JAVA_HOME="${JAVA_HOME:-}" DEVELOPER_DIR="${DEVELOPER_DIR:-}" CI=1)
}

kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do
    kill_tree "$child"
  done
  kill "$1" 2>/dev/null
}

lstart_of() {
  LC_ALL=C TZ=UTC ps -o lstart= -p "$1" 2>/dev/null | tr -s ' ' | sed 's/^ //; s/ $//'
}

record_pid() {
  local run="$1" pid="$2" label="$3"
  printf '%s %s %s\n' "$pid" "$(lstart_of "$pid")" "$label" >>"$run/ctl/pids"
}

# Runs a command with a kill timer of $1 seconds.
with_timer() {
  local t="$1" p w rc
  shift
  "$@" &
  p=$!
  ( sleep "$t" && kill_tree "$p" ) 2>/dev/null &
  w=$!
  wait "$p"
  rc=$?
  kill_tree "$w"
  return "$rc"
}

# ---- Maestro ----

# Installs the pinned release under $MX when missing: download, verify, then unpack.
maestro_ensure() {
  local dir="$MX/cli-$MAESTRO_VERSION" tmp sum
  mkdir -p "$MX/home" || return 1
  [ -L "$MX/home/.android" ] || ln -s "$HOME/.android" "$MX/home/.android" || return 1
  [ -n "${SMOKE_MAESTRO:-}" ] && return 0
  [ -x "$dir/maestro/bin/maestro" ] && return 0
  tmp="$MX/dl.$$"
  rm -rf "$tmp"
  mkdir -p "$tmp"
  if ! /usr/bin/curl -fsSL --retry 2 -o "$tmp/maestro.zip" "${SMOKE_MAESTRO_URL:-https://github.com/mobile-dev-inc/Maestro/releases/download/cli-$MAESTRO_VERSION/maestro.zip}"; then
    echo "maestro: download failed"
    rm -rf "$tmp"
    return 1
  fi
  # SMOKE_MAESTRO_SHA256 exists for tests only, as SMOKE_MAESTRO does.
  sum="$(shasum -a 256 "$tmp/maestro.zip" | cut -c1-64)"
  if [ "$sum" != "${SMOKE_MAESTRO_SHA256:-$MAESTRO_SHA256}" ]; then
    echo "maestro: sha256 mismatch $sum"
    rm -rf "$tmp"
    return 1
  fi
  if ! /usr/bin/unzip -q "$tmp/maestro.zip" -d "$tmp/x" || [ ! -x "$tmp/x/maestro/bin/maestro" ]; then
    echo "maestro: unpack failed"
    rm -rf "$tmp"
    return 1
  fi
  rm -rf "$dir"
  mv "$tmp/x" "$dir" && rm -rf "$tmp"
  echo "maestro: installed $MAESTRO_VERSION"
}

# maestro_run <token> <maestro test args...>: the device id and the runner's own host port.
maestro_run() {
  local tok="$1" id port jh
  shift
  id="$(plat "$tok" plat_id)" || { echo "maestro: no device id for $tok"; return 1; }
  port="$(plat "$tok" plat_port)"
  jh="${JAVA_HOME:-$(/usr/libexec/java_home 2>/dev/null)}"
  env MAESTRO_OPTS="-Duser.home=$MX/home" MAESTRO_CLI_NO_ANALYTICS=1 JAVA_HOME="$jh" \
    "$MAESTRO" --device "$id" test --driver-host-port "$port" "$@"
}

# ---- lock ----

lock_read() {
  local d="${1:-$H/lock}"
  LH="-" LE="-" LP="-"
  [ -f "$d/holder" ] && read -r LH LE LP <"$d/holder"
  [ -n "$LE" ] || LH="-" LE="-" LP="-"
  return 0
}

# Renamed into place: a reader never sees a half-written holder.
lock_write() {
  printf '%s %s %s\n' "$1" "$2" "$3" >"$H/lock/holder.$$" && mv -f "$H/lock/holder.$$" "$H/lock/holder"
}

lock_stale() {
  local age
  if [ "$LH" = "-" ]; then
    age=$(($(now) - $(stat -f %m "$H/lock" 2>/dev/null || now)))
    [ "$age" -ge 5 ]
    return
  fi
  if [ "$LP" != "-" ]; then
    ! kill -0 "$LP" 2>/dev/null
    return
  fi
  [ $(($(now) - LE)) -gt $((MAX_MINUTES * 60)) ]
}

lock_take() {
  local holder="$1" pid="${2:--}" e try stale judged
  mkdir -p "$H"
  for try in 1 2 3; do
    e="$(now)"
    if mkdir "$H/lock" 2>/dev/null; then
      lock_write "$holder" "$e" "$pid"
      echo "adw-lock: taken $e"
      return 0
    fi
    lock_read
    if ! lock_stale; then
      echo "adw-lock: held by $LH since $LE"
      return 3
    fi
    stale="$H/lock.stale.$e.$$"
    judged="$LH $LE $LP"
    if mv "$H/lock" "$stale" 2>/dev/null; then
      lock_read "$stale"
      if [ "$LH $LE $LP" != "$judged" ]; then
        # Another taker got there first and this is its live lock: put it back.
        [ -e "$H/lock" ] || mv "$stale" "$H/lock"
        echo "adw-lock: held by $LH since $LE"
        return 3
      fi
      echo "adw-lock: stale $LH since $LE — cleared"
      if [ "$LH" != "-" ] && [ -d "$H/runs/$LH" ]; then
        release_run "$H/runs/$LH" >/dev/null 2>&1
      fi
      rm -rf "$stale"
    fi
  done
  lock_read
  echo "adw-lock: held by $LH since $LE"
  return 3
}

lock_release() {
  local holder="$1"
  [ -d "$H/lock" ] || return 1
  lock_read
  if [ "$LH" != "$holder" ]; then
    echo "adw-lock: held by $LH since $LE"
    return 1
  fi
  rm -rf "$H/lock"
  echo "adw-lock: released"
}

lock_setpid() {
  lock_read
  [ "$LH" = "$1" ] && lock_write "$LH" "$LE" "$2"
}

# ---- floor ----

free_gb() {
  "${SMOKE_VM_STAT:-vm_stat}" | awk '/page size of/{for(i=1;i<=NF;i++) if($i=="of") p=$(i+1)} /Pages (free|inactive|speculative|purgeable):/{gsub("\\.","",$NF); s+=$NF} END{printf "%.2f\n", s*p/1073741824}'
}

busy_builders() {
  "${SMOKE_PS:-ps}" -Ao pcpu=,command= | awk '$1+0>=20' | grep -oE 'GradleDaemon|GradleWorkerMain|KotlinCompileDaemon|xcodebuild|swift-frontend' | sort -u
}

floor_check() {
  local gb a b n
  gb="$(free_gb)"
  if awk -v g="$gb" -v f="$FLOOR_GB" 'BEGIN{exit !(g<f)}'; then
    echo "floor: free memory ${gb} GB below ${FLOOR_GB} GB"
    return 1
  fi
  a="$(busy_builders)"
  sleep "${SMOKE_FLOOR_GAP:-3}"
  b="$(busy_builders)"
  for n in $a; do
    if printf '%s\n' "$b" | grep -qx "$n"; then
      echo "floor: $n busy"
      return 1
    fi
  done
  echo "floor: ok"
}

# ---- run folder ----

run_resolve() {
  local r="${1:-}" base
  [ -n "$r" ] || return 1
  case "$r" in /*) ;; *) r="$H/runs/$r" ;; esac
  [ -d "$r/ctl" ] || return 1
  base="$(cd "$H/runs" 2>/dev/null && pwd -P)" || return 1
  r="$(cd "$r" && pwd -P)" || return 1
  [ "$(dirname "$r")" = "$base" ] || return 1
  echo "$r"
}

state_of() { head -1 "$1/ctl/state" 2>/dev/null || echo launch; }

adapter_for() {
  case "$1" in
    android-small) echo "$SELF/android.sh" ;;
    iphone-smoke) echo "$SELF/ios.sh" ;;
    *) return 1 ;;
  esac
}

# Once per run: kill recorded pids, finalize, release devices and the lock.
release_run() {
  local run="$1" name pid rest label ls tok
  name="$(basename "$run")"
  mkdir "$run/ctl/released.lock" 2>/dev/null || return 0
  echo "$(now) $$" >>"$run/ctl/release.log"
  if [ -f "$run/ctl/pids" ]; then
    tail -r "$run/ctl/pids" | while read -r pid rest; do
      label="${rest##* }"
      ls="${rest% *}"
      [ "$pid" = "$$" ] && continue
      case "$label" in emulator-*) continue ;; esac
      [ -n "$ls" ] && [ "$(lstart_of "$pid")" = "$ls" ] && kill_tree "$pid"
    done
  fi
  [ -s "$run/ctl/reason" ] || echo "abandoned" >"$run/ctl/reason"
  "$NODE" "$SELF/audit.js" finalize "$run" >/dev/null 2>&1
  if [ -f "$run/ctl/took" ]; then
    for tok in $(sort -u "$run/ctl/took"); do
      (
        RUN="$run"
        # shellcheck source=/dev/null
        source "$(adapter_for "$tok")" && plat_release
      ) >>"$run/runner.log" 2>&1
    done
  fi
  lock_read
  [ "$LH" = "$name" ] && lock_release "$name" >/dev/null
  echo released >"$run/ctl/state"
  touch "$run/released"
}

cmd_abandon() {
  local run
  if ! run="$(run_resolve "${1:-}")"; then
    echo "abandon: no run"
    return 0
  fi
  echo "abandon: $run last state $(state_of "$run")"
  [ -e "$run/released" ] && return 0
  [ -s "$run/ctl/reason" ] || echo "abandoned" >"$run/ctl/reason"
  release_run "$run"
  return 0
}

# ---- launch ----

usage() {
  echo "launch: usage: smoke.sh launch --pr <N> --sha <sha> --cases <file> --devices <token,token> [--screens <file>] [--base <ref>]"
  exit 2
}

cmd_launch() {
  local pr="" sha="" cases="" devices="" screens="" base="" full head cross t name run sup out tree
  while [ $# -gt 0 ]; do
    case "$1" in
      --pr) pr="${2:-}"; shift 2 ;;
      --sha) sha="${2:-}"; shift 2 ;;
      --cases) cases="${2:-}"; shift 2 ;;
      --devices) devices="${2:-}"; shift 2 ;;
      --screens) screens="${2:-}"; shift 2 ;;
      --base) base="${2:-}"; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ "$pr" =~ ^[0-9]+$ ]] && [ -n "$sha" ] && [ -n "$cases" ] && [ -n "$devices" ] || usage
  [ "$pr" = 0 ] && [ -z "$base" ] && usage
  [ -f "$cases" ] || { echo "launch: no cases file $cases"; exit 2; }
  [ -z "$screens" ] || [ -f "$screens" ] || { echo "launch: no screens file $screens"; exit 2; }
  if ! "$NODE" "$SELF/cases.js" check "$cases"; then
    echo "launch: cases"
    exit 2
  fi
  if [ -n "$screens" ] && ! out="$("$NODE" "$SELF/cases.js" screens "$screens")"; then
    printf '%s\n' "$out"
    echo "launch: screens"
    exit 2
  fi
  for t in ${devices//,/ }; do
    case " $TOKENS " in *" $t "*) ;; *) echo "launch: unknown device $t"; exit 2 ;; esac
  done
  full="$(git -C "$MAIN" rev-parse --verify -q "$sha^{commit}")" || { echo "launch: unknown sha $sha"; exit 4; }
  if [ "$pr" != 0 ]; then
    read -r head cross base < <(gh pr view "$pr" --json headRefOid,isCrossRepository,baseRefOid --jq '[.headRefOid, (.isCrossRepository|tostring), .baseRefOid] | join(" ")') || { echo "launch: PR $pr not found"; exit 4; }
    [ "$cross" = false ] || { echo "launch: PR $pr is cross-repository"; exit 4; }
    [ "$head" = "$full" ] || { echo "launch: $sha is not the head of PR $pr"; exit 4; }
  fi
  git -C "$MAIN" rev-parse --verify -q "$base^{commit}" >/dev/null || { echo "launch: unknown base $base"; exit 4; }
  [ -z "${EXPO_PUBLIC_LABS_API_URL:-}" ] || { echo "launch: EXPO_PUBLIC_LABS_API_URL is set"; exit 4; }
  # Captured first: a pipe into grep -q fails open under pipefail.
  tree="$(git -C "$MAIN" ls-tree -r --name-only "$full")" || { echo "launch: cannot list $sha"; exit 4; }
  if grep -qE '(^|/)\.env' <<<"$tree"; then
    echo "launch: a .env file is in $sha"
    exit 4
  fi
  name="pr$pr-${full:0:7}-$(now)"
  # The lock comes first: taking a stale one releases the dead run's port and devices.
  out="$(lock_take "$name" "$$")" || { echo "$out"; exit 3; }
  if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    lock_release "$name" >/dev/null
    echo "launch: port $PORT busy"
    exit 4
  fi
  for t in ${devices//,/ }; do
    if (source "$(adapter_for "$t")" && plat_up); then
      lock_release "$name" >/dev/null
      echo "launch: $t already up"
      exit 4
    fi
  done
  echo "$out"
  run="$H/runs/$name"
  mkdir -p "$run/ctl" "$run/in" "$run/walk/flows" "$run/shots" "$run/screens" "$run/maestro"
  tr -d '\r' <"$cases" >"$run/in/cases.md"
  if [ -n "$screens" ]; then tr -d '\r' <"$screens" >"$run/in/screens.md"; else : >"$run/in/screens.md"; fi
  echo "$devices" >"$run/in/devices.txt"
  printf 'pr %s\nsha %s\nbase %s\ncaller %s\n' "$pr" "$full" "$base" "$PWD" >"$run/ctl/args"
  echo launch >"$run/ctl/state"
  nohup bash "$SELF/smoke.sh" supervise "$run" >>"$run/runner.log" 2>&1 </dev/null &
  sup=$!
  record_pid "$run" "$sup" supervisor
  lock_setpid "$name" "$sup"
  echo "run: $run"
  echo "supervisor: $sup"
}

# ---- supervise ----

arg() { awk -v k="$1" '$1==k{print $2}' "$RUN/ctl/args"; }

# A release (abandon) has begun: leave its state and reason as they are.
yield_to_release() {
  [ -d "$RUN/ctl/released.lock" ] && exit 0
  return 0
}

set_state() {
  yield_to_release
  echo "$1" >"$RUN/ctl/state"
  log "state $1"
}

fail() {
  yield_to_release
  echo "$*" >"$RUN/ctl/reason"
  log "fail: $*"
  exit 1
}

on_exit() {
  trap - EXIT
  trap '' TERM INT
  [ -e "$RUN/released" ] && return
  release_run "$RUN"
}

# Bash defers a trap while a foreground child runs: after TERM, end those children too.
watchdog() {
  local me c
  sleep "$1" && {
    echo "watchdog after $MAX_MINUTES minutes" >"$RUN/ctl/reason"
    me="$(awk '$NF=="watchdog"{print $1}' "$RUN/ctl/pids")"
    kill -TERM $$
    for c in $(pgrep -P $$); do
      [ "$c" = "$me" ] || kill_tree "$c"
    done
  }
}

on_term() {
  [ -s "$RUN/ctl/reason" ] || echo "stopped by TERM" >"$RUN/ctl/reason"
  exit 143
}

write_renders() {
  local base sha pr t out
  sha="$(arg sha)"
  base="$(arg base)"
  pr="$(arg pr)"
  if [ "$pr" != 0 ]; then
    gh pr diff "$pr" --name-only >"$RUN/in/changed.txt" || fail "gh pr diff failed"
  else
    git -C "$MAIN" diff --name-only "$base...$sha" >"$RUN/in/changed.txt" || fail "git diff failed"
  fi
  : >"$RUN/in/renders.txt"
  : >"$RUN/ctl/blocked-tokens"
  for t in $DEVICES; do
    out="$( (cd "$MAIN" && "$NODE" "$SELF/renders.js" "$sha" "$t" "$base" "${DEVICES// /,}") <"$RUN/in/changed.txt")" || fail "renders failed for $t"
    printf '%s\n' "$out" | sed '/^$/d' | sed "s/^/$t /" >>"$RUN/in/renders.txt"
    if [ -s "$RUN/in/changed.txt" ] && [ "$(printf '%s\n' "$out" | sed '/^$/d' | sort -u)" = "$(sed '/^$/d' "$RUN/in/changed.txt" | sort -u)" ]; then
      echo "$t" >>"$RUN/ctl/blocked-tokens"
    fi
  done
  : >"$RUN/in/blocked.txt"
  "$NODE" "$SELF/cases.js" devices "$RUN/in/cases.md" | while read -r id toks; do
    local walked=0 blocked=0 x
    for x in ${toks//,/ }; do
      case " $DEVICES " in *" $x "*) ;; *) continue ;; esac
      walked=$((walked + 1))
      grep -qx "$x" "$RUN/ctl/blocked-tokens" && blocked=$((blocked + 1))
    done
    [ "$walked" -gt 0 ] && [ "$walked" = "$blocked" ] && echo "$id" >>"$RUN/in/blocked.txt"
    write_spec_ac "$id" "$sha"
  done
}

# in/spec-AC-<n>.md: the case's Checks line and the spec paragraphs it names.
write_spec_ac() {
  local id="$1" sha="$2" out checks n f
  out="$RUN/in/spec-$id.md"
  checks="$(awk -v id="$id" '$0 ~ "^### "id"([^A-Za-z0-9_]|$)"{f=1; next} f && /^(### |## |<!-- \/smoke -->)/{exit} f && /^- \*\*Checks\*\*:/{sub(/^- \*\*Checks\*\*:[ \t]*/, ""); print; exit}' "$RUN/in/cases.md")"
  printf 'Checks: %s\n' "$checks" >"$out"
  for n in $(printf '%s\n' "$checks" | grep -oE 'AC [0-9]+' | awk '{print $2}' | sort -un); do
    for f in $(grep -E '^docs/adw/specs/.*\.md$' "$RUN/in/changed.txt"); do
      git -C "$MAIN" show "$sha:$f" 2>/dev/null | awk -v n="$n" -v f="$f" '
        $0 ~ "^- \\*\\*AC "n"\\*\\*" {p=1; print ""; print "From " f ":"; print; next}
        p && (/^- \*\*AC [0-9]+\*\*/ || /^$/ || /^#/) {p=0}
        p {print}' >>"$out"
    done
  done
}

start_metro() {
  local b="$H/build" i
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 && fail "port $PORT busy"
  echo "env -i HOME USER LOGNAME TMPDIR LANG PATH CI EXPO_PUBLIC_HEALTH_SOURCE npx expo start --port $PORT --clear" >"$RUN/ctl/metro.cmd"
  (cd "$b" && walker_env && exec env -i "${WENV[@]}" PATH="$(safe_path "$NPX")" CI=1 EXPO_PUBLIC_HEALTH_SOURCE=fake "$NPX" expo start --port "$PORT" --clear) >"$RUN/metro.log" 2>&1 </dev/null &
  record_pid "$RUN" $! metro
  for ((i = 0; i < ${SMOKE_METRO_TRIES:-90}; i++)); do
    curl -s "localhost:$PORT/status" 2>/dev/null | grep -q 'packager-status:running' && return 0
    sleep 2
  done
  fail "metro did not start on $PORT"
}

prepare_worktree() {
  local b="$H/build" sha hash
  sha="$(arg sha)"
  if [ ! -e "$b/.git" ]; then
    git -C "$MAIN" worktree add --detach "$b" "$sha" >>"$RUN/runner.log" 2>&1 || fail "git worktree add failed"
  fi
  git -C "$b" checkout -q -f --detach "$sha" || fail "checkout $sha failed"
  git -C "$b" clean -q -fdx -e node_modules -e android -e ios || fail "git clean failed"
  (cd "$b" && build_env && env -i "${BENV[@]}" "$NPM" ci) >>"$RUN/runner.log" 2>&1 || fail "npm ci failed"
  hash="$(cat "$b/package-lock.json" "$b/app.json" | shasum -a 256 | cut -c1-64)"
  CLEAN=""
  [ "$(cat "$H/native.txt" 2>/dev/null)" = "$hash" ] || CLEAN="--clean"
  NATIVE_HASH="$hash"
  printf 'sha %s\n' "$sha" >"$RUN/build.txt"
}

# Each platform step in a subshell that sources its adapter.
plat() {
  local tok="$1"
  shift
  (
    # shellcheck source=/dev/null
    source "$(adapter_for "$tok")" && "$@"
  )
}

walker_prompt() {
  cat <<EOF
Walk the smoke run in $RUN for the devices $(cat "$RUN/in/devices.txt").
Runner: bash $R/scripts/smoke/smoke.sh (only its step and shot commands, with the run folder $RUN).
Follow the app-smoke skill exactly. Write walk/result.md before you stop.
EOF
}

walker_argv() {
  WARGV=("$CLAUDE" -p --model sonnet --tools Read,Edit,Write,Bash --permission-mode dontAsk --setting-sources project
    --strict-mcp-config --no-session-persistence --append-system-prompt-file "$R/.claude/skills/app-smoke/SKILL.md"
    --allowedTools "Read(/$RUN/in/**)" "Read(/$RUN/shots/**)" "Read(/$RUN/screens/**)" "Read(/$RUN/walk/**)"
    "Read(/$R/.claude/skills/app-smoke/**)" "Edit(/$RUN/walk/**)" "Bash(bash $R/scripts/smoke/smoke.sh step $RUN *)"
    "Bash(bash $R/scripts/smoke/smoke.sh shot $RUN *)"
    --disallowedTools "Read(/$RUN/ctl/**)" "Edit(/$RUN/ctl/**)" "Read(//**/.env*)" "Read(~/.ssh/**)" "Read(~/.claude/**)"
    "Bash(git *)") # read-only git runs without an allow rule, even under dontAsk
}

run_walker() {
  local p rc
  walker_argv
  walker_env
  mkdir -p "$RUN/walk/flows"
  (cd "$RUN/walk" && walker_prompt | exec env -i "${WENV[@]}" "${WARGV[@]}") >"$RUN/walker.log" 2>&1 &
  p=$!
  record_pid "$RUN" "$p" walker
  wait "$p"
  rc=$?
  log "walker exit $rc"
  return "$rc"
}

cmd_supervise() {
  local t tries i out
  RUN="$(run_resolve "${1:-}")" || exit 2
  DEVICES="$(tr ',' ' ' <"$RUN/in/devices.txt")"
  trap on_exit EXIT
  trap on_term TERM INT
  # SMOKE_WATCHDOG_S exists for tests only.
  watchdog "${SMOKE_WATCHDOG_S:-$((MAX_MINUTES * 60))}" &
  record_pid "$RUN" $! watchdog
  set_state floor
  tries="${SMOKE_FLOOR_TRIES:-15}"
  for ((i = 1; ; i++)); do
    out="$(floor_check)" && break
    log "$out"
    [ "$i" -ge "$tries" ] && fail "${out#floor: } after $tries tries"
    sleep "${SMOKE_FLOOR_WAIT:-60}"
  done
  set_state worktree
  prepare_worktree
  out="$(maestro_ensure 2>&1)" || fail "$(printf '%s\n' "$out" | tail -1)"
  set_state renders
  write_renders
  set_state metro
  start_metro
  for t in $TOKENS; do
    case " $DEVICES " in *" $t "*) ;; *) continue ;; esac
    local p
    p="$(plat "$t" plat_name)"
    set_state "$p-build"
    plat "$t" plat_build "$H/build" >>"$RUN/runner.log" 2>&1 || fail "$p build failed"
    set_state "$p-boot"
    plat "$t" plat_boot >>"$RUN/runner.log" 2>&1 || fail "$t did not boot"
    plat "$t" plat_install "$H/build" >>"$RUN/runner.log" 2>&1 || fail "install on $t failed"
    plat "$t" plat_prepare >>"$RUN/runner.log" 2>&1 || fail "prepare on $t failed"
    set_state "$p-probe"
    if ! cmd_probe "$RUN" "$t" >>"$RUN/runner.log" 2>&1; then
      yield_to_release
      echo "$t probe failed before the walk" >"$RUN/ctl/driver-lost"
      fail "probe failed on $t"
    fi
  done
  echo "$NATIVE_HASH" >"$H/native.txt"
  set_state walk
  run_walker || fail "walker exit $?"
  set_state finalize
  echo "walk ended" >"$RUN/ctl/reason"
  exit 0
}

# ---- device commands (the walker's only device access) ----

device_ok() {
  local run="$1" tok="$2"
  grep -qE "(^|,)$tok(,|$)" "$run/in/devices.txt"
}

cmd_probe() {
  local run tok skip=0 id out rc stamp
  run="$(run_resolve "${1:-}")" || { echo "probe: no run"; return 1; }
  tok="${2:-}"
  [ "${3:-}" = "--skip-tap" ] && skip=1
  device_ok "$run" "$tok" || { echo "probe: unknown device $tok"; return 1; }
  RUN="$run" plat "$tok" plat_id >/dev/null || { echo "probe: no device id for $tok"; return 1; }
  maestro_ensure >"$run/maestro.install.log" 2>&1 || { tail -1 "$run/maestro.install.log"; return 1; }
  stamp="probe-$tok-$(now)"
  mkdir -p "$run/maestro/$stamp"
  out="$run/maestro/$stamp.log"
  with_timer "${SMOKE_PROBE_S:-150}" maestro_run "$tok" --debug-output "$run/maestro/$stamp" -e "SKIP_TAP=$skip" "$R/.maestro/smoke/probe.yaml" >"$out" 2>&1
  rc=$?
  sed '/^[[:space:]]*$/d' "$out" | tail -1
  return "$rc"
}

stepped() {
  awk -v s="$2" '$4==s{f=1} END{exit !f}' "$1/ctl/step.log" 2>/dev/null
}

cmd_step() {
  local run tok flow real stem ac rc result shot
  run="$(run_resolve "${1:-}")" || { echo "flow: no run"; return 2; }
  tok="${2:-}"
  flow="${3:-}"
  device_ok "$run" "$tok" || { echo "flow: unknown device $tok"; return 2; }
  [ -n "$flow" ] || { echo "flow: no flow"; return 2; }
  case "$flow" in /*) ;; *) flow="$run/walk/$flow" ;; esac
  "$NODE" "$SELF/flow.js" check "$run" "$flow" || return 2
  real="$(cd "$(dirname "$flow")" && pwd -P)/$(basename "$flow")"
  stem="$(basename "$real" .yaml)"
  [[ "$stem" == AC-*-"$tok"-* ]] || { echo "flow: $stem is not for $tok"; return 2; }
  ac="$(echo "$stem" | grep -oE '^AC-[0-9]+')"
  [ -e "$run/ctl/driver-lost" ] && { echo "flow: driver lost"; return 3; }
  stepped "$run" "$stem" && { echo "flow: $stem already ran, use the next number"; return 2; }
  # Run the checked copy, not the walker's file.
  mkdir -p "$run/maestro/$stem"
  cp "$real" "$run/maestro/$stem.yaml"
  "$NODE" "$SELF/flow.js" check "$run" "$flow" >/dev/null || return 2
  cmp -s "$real" "$run/maestro/$stem.yaml" || { echo "flow: changed while checked"; return 2; }
  RUN="$run" plat "$tok" plat_id >/dev/null || { echo "$tok no device id" >"$run/ctl/driver-lost"; return 3; }
  maestro_ensure >>"$run/runner.log" 2>&1 || { echo "$tok maestro not installed" >"$run/ctl/driver-lost"; echo "flow: driver lost"; return 3; }
  with_timer "${SMOKE_FLOW_S:-300}" maestro_run "$tok" --debug-output "$run/maestro/$stem" "$run/maestro/$stem.yaml" >"$run/maestro/$stem.log" 2>&1
  rc=$?
  rm -f "$run/shots/$stem.png"
  shot="shot: shots/$stem.png"
  if ! RUN="$run" plat "$tok" plat_shot "$run/shots/$stem.png" >/dev/null 2>&1; then
    # No image, no pass.
    rm -f "$run/shots/$stem.png"
    shot="shot: failed"
    rc=1
  fi
  result=pass
  [ "$rc" = 0 ] || result=fail
  echo "$(now) $ac $tok $stem $result shots/$stem.png" >>"$run/ctl/step.log"
  echo "flow: $result"
  echo "$shot"
  [ "$rc" = 0 ] && return 0
  if ! cmd_probe "$run" "$tok" >>"$run/runner.log" 2>&1; then
    echo "$tok probe failed after $stem" >"$run/ctl/driver-lost"
    return 3
  fi
  return 1
}

cmd_shot() {
  local run tok name rel
  run="$(run_resolve "${1:-}")" || { echo "shot: no run"; return 2; }
  tok="${2:-}"
  name="${3:-}"
  device_ok "$run" "$tok" || { echo "shot: unknown device $tok"; return 2; }
  "$NODE" -e 'process.exit(require(process.argv[1]).checkShotName(process.argv[2]) ? 0 : 1)' "$SELF/flow.js" "$name" || { echo "shot: name $name refused"; return 2; }
  case "$name" in
    SCREEN-*)
      # A failed step leaves the device on the probe's screen.
      if [ "$(awk -v t="$tok" '$3==t{r=$5} END{print r}' "$run/ctl/step.log" 2>/dev/null)" = fail ]; then
        echo "shot: the last flow on $tok failed, pass a flow to the screen first"
        return 2
      fi
      rel="screens/$name-$tok.png"
      ;;
    *)
      [[ "$name" == AC-*-"$tok"-* ]] || { echo "shot: $name is not for $tok"; return 2; }
      stepped "$run" "$name" && { echo "shot: $name is the image of a step"; return 2; }
      rel="shots/$name.png"
      ;;
  esac
  # A failed capture leaves no file for the audit to accept.
  RUN="$run" plat "$tok" plat_shot "$run/$rel" >/dev/null 2>&1 || { rm -f "$run/$rel"; echo "shot: failed"; return 2; }
  echo "shot: $rel"
}

cmd_walker_cmd() {
  RUN="$(run_resolve "${1:-}")" || { echo "walker-cmd: no run" >&2; return 2; }
  walker_argv
  printf '%s\0' "${WARGV[@]}"
}

cmd="${1:-}"
[ $# -gt 0 ] && shift
case "$cmd" in
  launch) cmd_launch "$@" ;;
  supervise) cmd_supervise "$@" ;;
  lock)
    case "${1:-}" in
      take)
        [ -n "${2:-}" ] || { echo "lock: usage"; exit 2; }
        pid="-"
        [ "${3:-}" = "--pid" ] && pid="${4:--}"
        lock_take "$2" "$pid"
        ;;
      release)
        [ -n "${2:-}" ] || { echo "lock: usage"; exit 2; }
        lock_release "$2"
        ;;
      *) echo "lock: usage: lock take <holder> [--pid <p>] | lock release <holder>"; exit 2 ;;
    esac
    ;;
  floor) floor_check ;;
  probe) cmd_probe "$@" ;;
  step) cmd_step "$@" ;;
  shot) cmd_shot "$@" ;;
  abandon) cmd_abandon "$@" ;;
  release-run)
    run="$(run_resolve "${1:-}")" || exit 0
    release_run "$run"
    ;;
  walker-cmd) cmd_walker_cmd "$@" ;;
  *)
    echo "usage: smoke.sh launch|lock|floor|probe|step|shot|abandon|walker-cmd ..."
    exit 2
    ;;
esac
