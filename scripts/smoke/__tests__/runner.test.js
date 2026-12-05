/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const SMOKE = path.join(__dirname, '..', 'smoke.sh');
const R = path.resolve(__dirname, '..', '..', '..');
const UDID = 'UDID-SMOKE-1';

jest.setTimeout(60000);

const CASES = `## Smoke
### AC-1 Scores — the list opens
- **Checks**: u1 AC 1
- **Device**: all
- **Entry point**: healthdashboard://visual/today
- **Preconditions**: fake source
- **Steps**:
  1. Tap \`Scores\`
- **Expected**:
  1. \`LOWEST FIRST\` shows
<!-- /smoke -->
`;

const FLOW = 'appId: dev.practice.healthdashboard\n---\n- tapOn: "Scores"\n';

let t;

function write(f, text, mode) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  if (mode) fs.chmodSync(f, mode);
}

// Stub tools log their argv to <stubs>/calls/<tool>.log; modes live in <stubs>/<name>.mode.
function makeStubs(dir) {
  const log = (tool) => `printf '%s\\n' "$*" >> "${dir}/calls/${tool}.log"`;
  const mode = (name, def) => `$(cat "${dir}/${name}.mode" 2>/dev/null || echo ${def})`;
  fs.mkdirSync(path.join(dir, 'calls'), { recursive: true });
  const stub = (name, body) => write(path.join(dir, name), `#!/bin/bash\n${log(name)}\n${body}\n`, 0o755);
  stub(
    'adb',
    `case "$*" in
  devices) echo "List of devices attached"; [ -e "${dir}/emu.up" ] && printf 'emulator-5570\\tdevice\\n'; exit 0 ;;
  *"getprop sys.boot_completed"*) echo 1 ;;
  *"emu avd name"*) echo Small_Phone; echo OK ;;
  *"emu kill"*) rm -f "${dir}/emu.up" ;;
  *"getprop persist.sys.timezone"*) echo UTC ;;
  *"exec-out screencap"*) printf 'PNGDATA' ;;
esac
exit 0`,
  );
  stub('emulator', `touch "${dir}/emu.up"\nexec sleep 600`);
  stub(
    'xcrun',
    `case "$*" in
  "simctl list devices"*) echo "== Devices =="; echo "-- iOS 27.0 --"; [ -e "${dir}/sim.created" ] && echo "    iphone-smoke (${UDID}) ($( [ -e "${dir}/sim.booted" ] && echo Booted || echo Shutdown)) " ; exit 0 ;;
  "simctl create"*) touch "${dir}/sim.created"; echo ${UDID} ;;
  "simctl boot"*) touch "${dir}/sim.booted" ;;
  "simctl shutdown"*) rm -f "${dir}/sim.booted" ;;
  "simctl io"*) printf 'PNGDATA' > "$5" ;;
esac
exit 0`,
  );
  stub(
    'maestro',
    `printf '%s %s\\n' "\${MAESTRO_OPTS:-}" "\${MAESTRO_CLI_NO_ANALYTICS:-}" >> "${dir}/calls/maestro-opts.log"
case "$*" in
  *probe.yaml*) [ "${mode('probe', 'pass')}" = pass ] && { echo "Assert done"; exit 0; } || { echo "Assertion is false"; exit 1; } ;;
  *) [ "${mode('flow', 'pass')}" = pass ] && exit 0 || exit 1 ;;
esac`,
  );
  stub(
    'claude',
    `printf '%s\\0' "$0" "$@" > "${dir}/calls/claude.argv"
env > "${dir}/calls/claude.env"
pwd > "${dir}/calls/claude.cwd"
cat > "${dir}/calls/claude.stdin"
[ "${mode('claude', 'rows')}" = hang ] && exec sleep 600
printf 'verdict: pending\\nbuild: pending\\n\\n| id | case | device | result | severity | evidence |\\n|---|---|---|---|---|---|\\n| G1 | AC-1 | android-small | could not test | - | - |\\n' > result.md
exit 0`,
  );
  stub('gh', `case "$*" in\n  "pr view"*) cat "${dir}/gh.view" ;;\n  "pr diff"*) cat "${dir}/gh.diff" ;;\nesac\nexit 0`);
  stub('npm', 'exit 0');
  stub(
    'npx',
    `case "$*" in
  *"prebuild --platform android"*)
    mkdir -p android; printf 'expo.sqlite.useSQLCipher=true\\n' > android/gradle.properties
    printf '#!/bin/bash\\nprintf "%%s\\\\n" "$*" >> "${dir}/calls/gradlew.log"\\ncase "$(cat "${dir}/gradle.mode" 2>/dev/null || echo ok)" in hang) exec sleep 600 ;; fail) exit 1 ;; esac\\nmkdir -p app/build/outputs/apk/debug; echo apk > app/build/outputs/apk/debug/app-debug.apk\\n' > android/gradlew
    chmod +x android/gradlew ;;
  *"prebuild --platform ios"*) mkdir -p ios/App.xcworkspace ;;
  *"expo start"*) exec sleep 600 ;;
esac
exit 0`,
  );
  stub(
    'xcodebuild',
    `case "${mode('xcode', 'ok')}" in hang) exec sleep 600 ;; fail) exit 1 ;; esac
for a in "$@"; do [ "$prev" = -derivedDataPath ] && dd="$a"; prev="$a"; done
mkdir -p "$dd/Build/Products/Debug-iphonesimulator/App.app"; echo bin > "$dd/Build/Products/Debug-iphonesimulator/App.app/App"
exit 0`,
  );
  stub('lsof', `[ -e "${dir}/port.busy" ] && exit 0; exit 1`);
  stub('curl', 'echo packager-status:running');
  stub(
    'vm_stat',
    `printf 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\\nPages free: %s.\\nPages inactive: 0.\\nPages speculative: 0.\\nPages purgeable: 0.\\n' "${mode('mem', '1000000')}"`,
  );
  stub('ps', `echo ' 0.0 /bin/zsh'`);
}

function makeRepo(dir) {
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  fs.mkdirSync(dir, { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  write(path.join(dir, 'app.json'), '{"expo":{"name":"a"}}\n');
  write(path.join(dir, 'package.json'), '{}\n');
  write(path.join(dir, 'package-lock.json'), '{}\n');
  write(path.join(dir, 'src/features/scores/components/scores-screen.tsx'), 'export const a = 1;\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  write(path.join(dir, 'src/features/scores/components/scores-screen.tsx'), 'export const a = 2;\n');
  git('commit', '-qam', 'head');
  const head = git('rev-parse', 'HEAD');
  git('checkout', '-q', '-b', 'envbranch');
  write(path.join(dir, '.env.local'), 'X=1\n');
  git('add', '.env.local');
  git('commit', '-qm', 'env');
  const withEnv = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'main');
  return { base, head, withEnv };
}

beforeEach(() => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'smokerun-')));
  const stubs = path.join(root, 'stubs');
  makeStubs(stubs);
  const main = path.join(root, 'main');
  const shas = makeRepo(main);
  write(path.join(root, 'cases.md'), CASES);
  t = { root, stubs, main, home: path.join(root, 'h'), ...shas, procs: [] };
});

afterEach(() => {
  // Release anything a test left behind.
  const runs = path.join(t.home, 'runs');
  if (fs.existsSync(runs)) for (const r of fs.readdirSync(runs)) sh(['abandon', path.join(runs, r)]);
  spawnSync('git', ['-C', t.main, 'worktree', 'remove', '--force', path.join(t.home, 'build')]);
  fs.rmSync(t.root, { recursive: true, force: true });
});

function env(extra = {}) {
  const e = { ...process.env };
  delete e.EXPO_PUBLIC_LABS_API_URL;
  return {
    ...e,
    PATH: `${t.stubs}:${process.env.PATH}`,
    SMOKE_HOME: t.home,
    SMOKE_MAIN: t.main,
    SMOKE_ADB: path.join(t.stubs, 'adb'),
    SMOKE_EMULATOR: path.join(t.stubs, 'emulator'),
    SMOKE_XCRUN: path.join(t.stubs, 'xcrun'),
    SMOKE_MAESTRO: path.join(t.stubs, 'maestro'),
    SMOKE_CLAUDE: path.join(t.stubs, 'claude'),
    SMOKE_XCODEBUILD: path.join(t.stubs, 'xcodebuild'),
    SMOKE_VM_STAT: path.join(t.stubs, 'vm_stat'),
    SMOKE_PS: path.join(t.stubs, 'ps'),
    SMOKE_FLOOR_GAP: '0',
    SMOKE_FLOOR_WAIT: '0',
    ...extra,
  };
}

function sh(args, extra) {
  return spawnSync('bash', [SMOKE, ...args], { env: env(extra), encoding: 'utf8', cwd: R });
}

function setMode(name, value) {
  fs.writeFileSync(path.join(t.stubs, `${name}.mode`), value);
}

function launch(extra = {}, args = {}) {
  const a = { '--pr': '0', '--base': t.base, '--sha': t.head, '--cases': path.join(t.root, 'cases.md'), '--devices': 'android-small,iphone-smoke', ...args };
  const argv = ['launch'];
  for (const [k, v] of Object.entries(a)) if (v !== null) argv.push(k, v);
  const r = sh(argv, extra);
  const run = (r.stdout.match(/^run: (.+)$/m) || [])[1];
  const sup = Number((r.stdout.match(/^supervisor: (\d+)$/m) || [])[1]);
  return { ...r, run, sup };
}

function waitFor(pred, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    execFileSync('sleep', ['0.2']);
  }
  return pred();
}

const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const calls = (tool) => read(path.join(t.stubs, 'calls', `${tool}.log`));
const alive = (pid) => {
  const st = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
  return st !== '' && !st.startsWith('Z');
};
const pidsOf = (run) =>
  Object.fromEntries(
    read(path.join(run, 'ctl', 'pids'))
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const f = l.split(' ');
        return [f[f.length - 1], Number(f[0])];
      }),
  );

function makeRun(devices = 'android-small') {
  const run = path.join(t.home, 'runs', 'pr0-abc1234-1');
  for (const d of ['ctl', 'in', 'walk/flows', 'shots', 'screens', 'maestro']) fs.mkdirSync(path.join(run, d), { recursive: true });
  write(path.join(run, 'in', 'devices.txt'), devices + '\n');
  write(path.join(run, 'in', 'cases.md'), CASES);
  write(path.join(run, 'ctl', 'state'), 'walk\n');
  return run;
}

describe('AC 6 launch refusals', () => {
  it('exits 4 with EXPO_PUBLIC_LABS_API_URL set', () => {
    const r = launch({ EXPO_PUBLIC_LABS_API_URL: 'x' });
    expect(r.status).toBe(4);
    expect(r.stdout).toMatch(/^launch: EXPO_PUBLIC_LABS_API_URL is set$/m);
  });

  it('exits 4 with a .env file at the sha', () => {
    const r = launch({}, { '--sha': t.withEnv });
    expect(r.status).toBe(4);
    expect(r.stdout).toMatch(/^launch: a \.env file is in /m);
  });

  it('exits 4 for a cross-repository PR', () => {
    write(path.join(t.stubs, 'gh.view'), `${t.head} true ${t.base}\n`);
    const r = launch({}, { '--pr': '7', '--base': null });
    expect(r.status).toBe(4);
    expect(r.stdout).toMatch(/cross-repository/);
  });

  it('exits 4 for a sha that is not the PR head', () => {
    write(path.join(t.stubs, 'gh.view'), `${t.base} false ${t.base}\n`);
    const r = launch({}, { '--pr': '7', '--base': null });
    expect(r.status).toBe(4);
    expect(r.stdout).toMatch(/is not the head of PR 7/);
  });

  it('exits 4 for an unknown sha, a busy port and a device already up', () => {
    expect(launch({}, { '--sha': 'f'.repeat(40) }).status).toBe(4);
    write(path.join(t.stubs, 'port.busy'), '');
    expect(launch().status).toBe(4);
    fs.rmSync(path.join(t.stubs, 'port.busy'));
    write(path.join(t.stubs, 'emu.up'), '');
    expect(launch().stdout).toMatch(/^launch: android-small already up$/m);
  });

  it('exits 2 on usage, a bad case file and a bad device word', () => {
    expect(launch({}, { '--sha': null }).status).toBe(2);
    expect(launch({}, { '--devices': 'pixel' }).status).toBe(2);
    write(path.join(t.root, 'bad.md'), '## Smoke\n### AC-1 x\n<!-- /smoke -->\n');
    const r = launch({}, { '--cases': path.join(t.root, 'bad.md') });
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/^cases: AC-1: no Checks$/m);
  });

  it('exits 3 with the lock held; abandon is then a no-op; a relaunch after release exits 0', () => {
    expect(sh(['lock', 'take', 'other']).status).toBe(0);
    const r = launch();
    expect(r.status).toBe(3);
    expect(r.stdout).toMatch(/^adw-lock: held by other since \d+$/m);
    const a = sh(['abandon']);
    expect(a.stdout).toBe('abandon: no run\n');
    expect(read(path.join(t.home, 'lock', 'holder'))).toMatch(/^other /);
    expect(sh(['lock', 'release', 'other']).status).toBe(0);
    setMode('claude', 'hang');
    const ok = launch();
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/^adw-lock: taken \d+\nrun: .+\nsupervisor: \d+\n$/);
  });

  it('abandon with no run exits 0', () => {
    const r = sh(['abandon']);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('abandon: no run\n');
  });
});

describe('AC 6 supervisor', () => {
  it('walks: adapter calls carry the device id, the walker argv equals the spec, result written', () => {
    const r = launch({ SMOKE_CANARY: 'canary-value-123' });
    expect(r.status).toBe(0);
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    const result = read(path.join(r.run, 'result.md'));
    expect(result.split('\n')[0]).toBe('verdict: defects 0 (0 blocking), gaps 1');
    expect(result.split('\n')[1]).toBe(`build: ${t.head} · devices android-small,iphone-smoke`);
    const states = read(path.join(r.run, 'runner.log')).match(/state \S+/g);
    expect(states).toEqual(
      ['floor', 'worktree', 'renders', 'metro', 'android-build', 'android-boot', 'android-probe', 'ios-build', 'ios-boot', 'ios-probe', 'walk', 'finalize'].map((s) => `state ${s}`),
    );
    expect(read(path.join(r.run, 'ctl', 'state')).trim()).toBe('released');
    for (const line of calls('adb').trim().split('\n')) {
      if (line !== 'devices') expect(line).toMatch(/^-s emulator-5570 /);
    }
    for (const line of calls('xcrun').trim().split('\n')) {
      if (!/^simctl (list devices|create)/.test(line)) expect(line).toContain(UDID);
    }
    for (const line of calls('maestro').trim().split('\n')) {
      expect(line).toMatch(new RegExp(`^--device (emulator-5570 test --driver-host-port 7570|${UDID} test --driver-host-port 7571) `));
    }
    for (const line of calls('maestro-opts').trim().split('\n')) {
      expect(line).toBe(`-Duser.home=${t.home}/maestro/home 1`);
    }
    expect(fs.readlinkSync(path.join(t.home, 'maestro', 'home', '.android'))).toBe(path.join(os.homedir(), '.android'));
    const run = r.run;
    const argv = read(path.join(t.stubs, 'calls', 'claude.argv')).split('\0').slice(1, -1);
    expect(argv).toEqual([
      '-p',
      '--model',
      'sonnet',
      '--tools',
      'Read,Edit,Write,Bash',
      '--permission-mode',
      'dontAsk',
      '--setting-sources',
      'project',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--append-system-prompt-file',
      `${R}/.claude/skills/app-smoke/SKILL.md`,
      '--allowedTools',
      `Read(/${run}/in/**)`,
      `Read(/${run}/shots/**)`,
      `Read(/${run}/screens/**)`,
      `Read(/${run}/walk/**)`,
      `Read(/${R}/.claude/skills/app-smoke/**)`,
      `Edit(/${run}/walk/**)`,
      `Bash(bash ${R}/scripts/smoke/smoke.sh step ${run} *)`,
      `Bash(bash ${R}/scripts/smoke/smoke.sh shot ${run} *)`,
      '--disallowedTools',
      `Read(/${run}/ctl/**)`,
      `Edit(/${run}/ctl/**)`,
      'Read(//**/.env*)',
      'Read(~/.ssh/**)',
      'Read(~/.claude/**)',
      'Bash(git *)',
    ]);
    const wenv = read(path.join(t.stubs, 'calls', 'claude.env'));
    expect(wenv).not.toContain('canary-value-123');
    expect(wenv.split('\n').filter(Boolean).map((l) => l.split('=')[0]).sort()).toEqual(['HOME', 'LANG', 'LOGNAME', 'PATH', 'PWD', 'SHLVL', 'TMPDIR', 'USER', '_'].sort());
    expect(read(path.join(t.stubs, 'calls', 'claude.cwd')).trim()).toBe(path.join(run, 'walk'));
    expect(read(path.join(run, 'ctl', 'metro.cmd'))).not.toMatch(/=/);
    const build = read(path.join(run, 'build.txt'));
    expect(build).toMatch(/^android-small tz UTC$/m);
    expect(build).toMatch(/^iphone-smoke tz /m);
    expect(read(path.join(run, 'in', 'changed.txt')).trim()).toBe('src/features/scores/components/scores-screen.tsx');
    expect(read(path.join(run, 'in', 'blocked.txt'))).toBe('');
    expect(fs.existsSync(path.join(t.home, 'lock'))).toBe(false);
    expect(calls('adb')).toMatch(/emu kill/);
    expect(calls('xcrun')).toMatch(/simctl shutdown/);
    expect(calls('gradlew')).toMatch(/--no-daemon :app:assembleDebug -PreactNativeArchitectures=arm64-v8a -Pkotlin.compiler.execution.strategy=in-process/);
  });

  it('a failed build ends released with not run — android-build', () => {
    setMode('gradle', 'fail');
    const r = launch();
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toBe('verdict: not run — android-build: android build failed');
    expect(fs.existsSync(path.join(t.home, 'lock'))).toBe(false);
  });

  it('a failed probe ends not runnable with the driver lost line', () => {
    setMode('probe', 'fail');
    const r = launch({}, { '--devices': 'android-small' });
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    const res = read(path.join(r.run, 'result.md')).split('\n');
    expect(res[0]).toBe('verdict: not runnable — android-small: probe failed before the walk');
    expect(res[2]).toBe('driver lost: android-small — probe failed before the walk');
  });

  it('floor retry exhaustion ends not run — floor', () => {
    setMode('mem', '10');
    const r = launch({ SMOKE_FLOOR_TRIES: '1' });
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toMatch(/^verdict: not run — floor: free memory .* after 1 tries$/);
  });

  it.each([
    ['android-small', 'gradle', 'gradle'],
    ['iphone-smoke', 'xcode', 'xcodebuild'],
  ])('abandon during the %s build kills the supervisor, Metro and %s', (device, modeName, label) => {
    setMode(modeName, 'hang');
    const r = launch({}, { '--devices': device });
    expect(waitFor(() => pidsOf(r.run)[label] !== undefined)).toBe(true);
    const pids = pidsOf(r.run);
    expect(pids.supervisor).toBe(r.sup);
    const a = sh(['abandon', r.run]);
    expect(a.stdout).toMatch(new RegExp(`^abandon: ${r.run} last state ${device === 'android-small' ? 'android' : 'ios'}-build$`, 'm'));
    expect(waitFor(() => !alive(pids.supervisor) && !alive(pids.metro) && !alive(pids[label]), 10000)).toBe(true);
    expect(fs.existsSync(path.join(r.run, 'released'))).toBe(true);
    expect(fs.existsSync(path.join(t.home, 'lock'))).toBe(false);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toMatch(/^verdict: not run — [a-z]+-build: abandoned$/);
  });

  it.each([
    ['android-small', 'gradle', 'gradle', 'android'],
    ['iphone-smoke', 'xcode', 'xcodebuild', 'ios'],
  ])('the watchdog ends a hung %s build', (device, modeName, label, p) => {
    setMode(modeName, 'hang');
    const r = launch({ SMOKE_WATCHDOG_S: '5' }, { '--devices': device });
    expect(waitFor(() => pidsOf(r.run)[label] !== undefined)).toBe(true);
    const pids = pidsOf(r.run);
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')), 30000)).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toBe(`verdict: not run — ${p}-build: watchdog after 60 minutes`);
    expect(waitFor(() => !alive(pids.supervisor) && !alive(pids.metro) && !alive(pids[label]), 10000)).toBe(true);
    expect(fs.existsSync(path.join(t.home, 'lock'))).toBe(false);
  });

  it('the watchdog ends a hung npm ci', () => {
    write(path.join(t.stubs, 'npm'), '#!/bin/bash\nexec sleep 600\n', 0o755);
    const r = launch({ SMOKE_WATCHDOG_S: '3' }, { '--devices': 'android-small' });
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')), 30000)).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toBe('verdict: not run — worktree: watchdog after 60 minutes');
    expect(waitFor(() => !alive(r.sup), 10000)).toBe(true);
  });

  it('a walker that exits non-zero ends the run with its status', () => {
    write(path.join(t.stubs, 'claude'), '#!/bin/bash\ncat >/dev/null\nexit 7\n', 0o755);
    const r = launch({}, { '--devices': 'android-small' });
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toBe('verdict: not run — walk: walker exit 7');
  });

  it('exits 2 on a screens row the audit would skip', () => {
    write(path.join(t.root, 'screens.md'), '## Screens\n- SCREEN-1 · Scores · android\n');
    const r = launch({}, { '--screens': path.join(t.root, 'screens.md') });
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/^cases: SCREEN-1: unknown device android$/m);
    expect(fs.existsSync(path.join(t.home, 'lock'))).toBe(false);
  });

  it('two concurrent abandons release once', async () => {
    setMode('claude', 'hang');
    const r = launch({}, { '--devices': 'android-small' });
    expect(waitFor(() => read(path.join(r.run, 'ctl', 'state')).trim() === 'walk')).toBe(true);
    const go = () =>
      new Promise((resolve) => {
        const p = spawn('bash', [SMOKE, 'abandon', r.run], { env: env() });
        p.on('close', resolve);
      });
    await Promise.all([go(), go()]);
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    expect(read(path.join(r.run, 'ctl', 'release.log')).trim().split('\n')).toHaveLength(1);
    // The supervisor, woken by its killed walker, must not overwrite the abandoned state.
    expect(waitFor(() => !alive(r.sup), 10000)).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toBe('verdict: not run — walk: abandoned');
    expect(read(path.join(r.run, 'ctl', 'state')).trim()).toBe('released');
    expect(sh(['abandon', r.run]).stdout).toBe(`abandon: ${r.run} last state released\n`);
  });
});

describe('AC 6 step, shot, probe', () => {
  it('step exits 2 on a refused flow', () => {
    const run = makeRun();
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW + '- runScript: x.js\n');
    const r = sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']);
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/^flow: runScript refused$/m);
    expect(calls('maestro')).toBe('');
  });

  it('step exits 2 on a flow for another device', () => {
    const run = makeRun('android-small,iphone-smoke');
    write(path.join(run, 'walk/flows/AC-1-iphone-smoke-1.yaml'), FLOW);
    expect(sh(['step', run, 'android-small', 'flows/AC-1-iphone-smoke-1.yaml']).status).toBe(2);
  });

  it('step passes, logs and shoots', () => {
    const run = makeRun();
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW);
    const r = sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('flow: pass\nshot: shots/AC-1-android-small-1.png\n');
    expect(read(path.join(run, 'ctl', 'step.log'))).toMatch(/^\d+ AC-1 android-small AC-1-android-small-1 pass shots\/AC-1-android-small-1\.png$/m);
    expect(fs.existsSync(path.join(run, 'shots', 'AC-1-android-small-1.png'))).toBe(true);
    expect(calls('maestro')).toMatch(/^--device emulator-5570 test /m);
  });

  it('step exits 1 on a failed flow with a live driver', () => {
    setMode('flow', 'fail');
    const run = makeRun();
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW);
    const r = sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^flow: fail$/m);
  });

  it('step exits 3 and writes driver-lost when the probe fails', () => {
    setMode('flow', 'fail');
    setMode('probe', 'fail');
    const run = makeRun();
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW);
    expect(sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']).status).toBe(3);
    expect(read(path.join(run, 'ctl', 'driver-lost'))).toMatch(/^android-small probe failed after AC-1-android-small-1/);
    expect(sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']).status).toBe(3);
  });

  it('step does not wait for another Maestro: it runs at once on the runner port', () => {
    const run = makeRun();
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW);
    const tag = `maestro.cli.AppKt-smoke-test-${process.pid}`;
    const foreign = spawn('bash', ['-c', `exec -a ${tag} sleep 30`], { stdio: 'ignore' });
    try {
      expect(waitFor(() => spawnSync('pgrep', ['-f', tag]).status === 0, 5000)).toBe(true);
      const start = Date.now();
      const r = sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']);
      expect(r.status).toBe(0);
      expect(Date.now() - start).toBeLessThan(20000);
      expect(fs.existsSync(path.join(run, 'ctl', 'driver-lost'))).toBe(false);
      expect(calls('maestro')).toMatch(/^--device emulator-5570 test --driver-host-port 7570 /m);
    } finally {
      foreign.kill();
    }
  });

  it('shot refuses a bad name and writes a screen image', () => {
    const run = makeRun();
    expect(sh(['shot', run, 'android-small', '../x']).status).toBe(2);
    const r = sh(['shot', run, 'android-small', 'SCREEN-1']);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('shot: screens/SCREEN-1-android-small.png\n');
  });

  it('step refuses a stem that already ran and shot refuses its image', () => {
    const run = makeRun();
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW);
    expect(sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']).status).toBe(0);
    expect(sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']).status).toBe(2);
    expect(sh(['shot', run, 'android-small', 'AC-1-android-small-1']).status).toBe(2);
  });

  it('a step with no screenshot is not a pass, and no screen shot follows a failed step', () => {
    const run = makeRun();
    write(path.join(t.stubs, 'adb'), '#!/bin/bash\ncase "$*" in *screencap*) exit 1 ;; esac\nexit 0\n', 0o755);
    write(path.join(run, 'walk/flows/AC-1-android-small-1.yaml'), FLOW);
    const r = sh(['step', run, 'android-small', 'flows/AC-1-android-small-1.yaml']);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('flow: fail\nshot: failed\n');
    expect(fs.existsSync(path.join(run, 'shots', 'AC-1-android-small-1.png'))).toBe(false);
    const s = sh(['shot', run, 'android-small', 'SCREEN-1']);
    expect(s.status).toBe(2);
    expect(s.stdout).toMatch(/^shot: the last flow on android-small failed/);
  });

  it('a failed shot leaves no image', () => {
    const run = makeRun();
    write(path.join(t.stubs, 'adb'), '#!/bin/bash\ncase "$*" in *screencap*) exit 1 ;; esac\nexit 0\n', 0o755);
    expect(sh(['shot', run, 'android-small', 'SCREEN-1']).status).toBe(2);
    expect(fs.existsSync(path.join(run, 'screens', 'SCREEN-1-android-small.png'))).toBe(false);
  });

  it('probe --skip-tap passes SKIP_TAP=1 and a failing Maestro makes probe exit 1', () => {
    const run = makeRun();
    expect(sh(['probe', run, 'android-small', '--skip-tap']).status).toBe(0);
    expect(calls('maestro')).toMatch(/-e SKIP_TAP=1 /);
    expect(sh(['probe', run, 'android-small']).status).toBe(0);
    expect(calls('maestro')).toMatch(/-e SKIP_TAP=0 /);
    setMode('probe', 'fail');
    const r = sh(['probe', run, 'android-small']);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('Assertion is false\n');
  });

  it('walker-cmd prints the walker argv NUL-separated', () => {
    const run = makeRun();
    const out = execFileSync('bash', [SMOKE, 'walker-cmd', run], { env: env(), encoding: 'utf8' }).split('\0');
    expect(out[1]).toBe('-p');
    expect(out).toContain(`Edit(/${run}/walk/**)`);
  });
});

describe('runner-private Maestro', () => {
  // A zip shaped like the release asset: maestro/bin/maestro.
  function fakeZip() {
    const src = path.join(t.root, 'zipsrc');
    write(path.join(src, 'maestro', 'bin', 'maestro'), `#!/bin/bash\nprintf '%s\\n' "$*" >> "${t.stubs}/calls/pinned.log"\necho "Assert done"\n`, 0o755);
    const zip = path.join(t.root, 'maestro.zip');
    execFileSync('zip', ['-qr', zip, 'maestro'], { cwd: src });
    const sum = execFileSync('shasum', ['-a', '256', zip], { encoding: 'utf8' }).slice(0, 64);
    return { url: `file://${zip}`, sum };
  }
  const pinned = () => path.join(t.home, 'maestro', 'cli-2.13.0', 'maestro', 'bin', 'maestro');

  it('installs the pinned copy when missing, verified, then runs it on the runner port', () => {
    const run = makeRun();
    const z = fakeZip();
    const r = sh(['probe', run, 'android-small'], { SMOKE_MAESTRO: '', SMOKE_MAESTRO_URL: z.url, SMOKE_MAESTRO_SHA256: z.sum });
    expect(r.status).toBe(0);
    expect(fs.existsSync(pinned())).toBe(true);
    expect(read(path.join(t.stubs, 'calls', 'pinned.log'))).toMatch(/^--device emulator-5570 test --driver-host-port 7570 /m);
    expect(fs.readdirSync(path.join(t.home, 'maestro')).sort()).toEqual(['cli-2.13.0', 'home']);
  });

  it('refuses a download whose sha256 differs from the pin and installs nothing', () => {
    const run = makeRun();
    const z = fakeZip();
    const r = sh(['probe', run, 'android-small'], { SMOKE_MAESTRO: '', SMOKE_MAESTRO_URL: z.url });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^maestro: sha256 mismatch [0-9a-f]{64}$/m);
    expect(fs.existsSync(pinned())).toBe(false);
    expect(read(path.join(t.stubs, 'calls', 'pinned.log'))).toBe('');
    expect(fs.readdirSync(path.join(t.home, 'maestro'))).toEqual(['home']);
  });

  it('a failed download installs nothing', () => {
    const run = makeRun();
    const r = sh(['probe', run, 'android-small'], { SMOKE_MAESTRO: '', SMOKE_MAESTRO_URL: `file://${t.root}/missing.zip` });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^maestro: download failed$/m);
    expect(fs.existsSync(pinned())).toBe(false);
  });

  it('a supervisor that cannot install Maestro ends not run before any build', () => {
    const r = launch({ SMOKE_MAESTRO: '', SMOKE_MAESTRO_URL: `file://${t.root}/missing.zip` }, { '--devices': 'android-small' });
    expect(waitFor(() => fs.existsSync(path.join(r.run, 'released')))).toBe(true);
    expect(read(path.join(r.run, 'result.md')).split('\n')[0]).toBe('verdict: not run — worktree: maestro: download failed');
    expect(calls('gradlew')).toBe('');
  });

  it('pins the official 2.13.0 release and its sha256', () => {
    const src = read(SMOKE);
    expect(src).toMatch(/^MAESTRO_VERSION=2\.13\.0$/m);
    expect(src).toMatch(/^MAESTRO_SHA256=ccc536679ed35e3a84b7e9e5c364f2371204c291fb331fec8c00e3e496dda5ff$/m);
    expect(src).toContain('https://github.com/mobile-dev-inc/Maestro/releases/download/cli-$MAESTRO_VERSION/maestro.zip');
  });

  it('step runs Maestro with the private home on the iOS runner port', () => {
    const run = makeRun('iphone-smoke');
    write(path.join(t.stubs, 'sim.created'), '');
    write(path.join(run, 'walk/flows/AC-1-iphone-smoke-1.yaml'), FLOW);
    const r = sh(['step', run, 'iphone-smoke', 'flows/AC-1-iphone-smoke-1.yaml']);
    expect(r.status).toBe(0);
    expect(calls('maestro')).toMatch(new RegExp(`^--device ${UDID} test --driver-host-port 7571 `, 'm'));
    expect(calls('maestro-opts').trim()).toBe(`-Duser.home=${t.home}/maestro/home 1`);
  });
});
