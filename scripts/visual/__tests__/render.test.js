/** @jest-environment node */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const RENDER = path.join(__dirname, '..', 'render.sh');
const R = path.resolve(__dirname, '..', '..', '..');
const SYSTEM_PATH = ['/usr/bin', '/bin'];
const IMAGE = 'system-images;android-34;google_apis_playstore;arm64-v8a';
const IMAGE_DIR = 'Library/Android/sdk/system-images/android-34/google_apis_playstore/arm64-v8a';
const PORTS = [5572, 5574, 5576, 5578, 5580, 5582, 5584];
const OLD_START = 'Thu Jan 1 00:00:00 1970';

jest.setTimeout(90000);

// The scripts under test see only stubs and these directories, so no real tool may live there.
beforeAll(() => {
  for (const dir of SYSTEM_PATH) {
    for (const tool of ['adb', 'emulator', 'avdmanager', 'maestro', 'npx', 'magick']) {
      if (fs.existsSync(path.join(dir, tool))) throw new Error(`unsafe: a real ${tool} in ${dir}`);
    }
  }
});

let t;

function write(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mode) fs.chmodSync(file, mode);
}

const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
const list = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

function makeStubs(T) {
  const stub = (file, name, body, log = true) =>
    write(file, `#!/bin/bash\nT="${T}"\n${log ? `echo "${name} $*" >>"$T/calls.log"\n` : ''}${body}\n`, 0o755);
  const mode = (name, def) => `$(cat "$T/${name}.mode" 2>/dev/null || echo ${def})`;
  const hang = (file) => `{ echo $$ >"$T/${file}"; echo $$ >>"$T/pids"; exec /bin/sleep 600; }`;
  const snapshot = (who) =>
    `for r in "$T"/home/.cache/healthdashboard-render/runs/*; do [ -d "$r" ] && echo "${who} \${r##*/} $(ls "$r" | tr '\\n' ' ')" >>"$T/snap.log"; done`;
  const sdk = path.join(T, 'home/Library/Android/sdk');

  stub(
    path.join(sdk, 'emulator/emulator'),
    'emulator',
    `if [ "$1" = -list-avds ]; then [ "${mode('list', 'ok')}" = fail ] && exit 1; cat "$T/avds" 2>/dev/null; exit 0; fi
${snapshot('emulator')}
avd="" port=none
while [ $# -gt 0 ]; do case "$1" in -avd) avd="$2"; shift ;; -port) port="$2"; shift ;; esac; shift; done
echo $$ >>"$T/emulator.pids"
[ "${mode('emu', 'run')}" = die ] && exit 1
echo "$$ $avd" >"$T/emu/$port"
exec /bin/sleep 600`,
  );
  stub(
    path.join(sdk, 'cmdline-tools/latest/bin/avdmanager'),
    'avdmanager',
    `name="" prev=""
for a in "$@"; do [ "$prev" = -n ] && name="$a"; prev="$a"; done
case "$1 $2" in
  "create avd") ${snapshot('create')}
    [ "${mode('create', 'ok')}" = hang ] && ${hang('create.pid')}
    echo "$name" >>"$T/avds" ;;
  "delete avd") [ "${mode('delete', 'ok')}" = fail ] && exit 1
    grep -vx "$name" "$T/avds" >"$T/avds.tmp"; mv "$T/avds.tmp" "$T/avds" ;;
esac
exit 0`,
  );
  stub(
    path.join(T, 'home/.maestro/bin/maestro'),
    'maestro',
    `case "${mode('flow', 'pass')}" in
  hang) ${hang('maestro.pid')} ;;
  fail) exit 1 ;;
esac
exit 0`,
  );

  const bin = (name, body, log) => stub(path.join(T, 'bin', name), name, body, log);
  bin(
    'adb',
    `serial=""
if [ "$1" = -s ]; then serial="$2"; shift 2; fi
port="\${serial#emulator-}"
live() { read -r pid avd 2>/dev/null <"$T/emu/$port" && kill -0 "$pid" 2>/dev/null; }
case "$*" in
  devices) echo "List of devices attached"
    for f in "$T"/emu/*; do port="\${f##*/}"; live && printf 'emulator-%s\\tdevice\\n' "$port"; done ;;
  "emu avd name") live || exit 1; echo "$avd"; echo OK ;;
  "emu kill") live && kill "$pid" ;;
  "shell getprop sys.boot_completed") m="${mode('boot', '1')}"
    [ "$m" = hang ] && ${hang('getprop.pid')}
    echo "$m" ;;
  install*) [ "${mode('install', 'ok')}" = fail ] && exit 1 ;;
  "exec-out screencap"*) printf 'PNGDATA' ;;
  "shell dumpsys activity activities") echo "ResumedActivity launcher" ;;
esac
exit 0`,
  );
  bin('npx', hang('metro.pid'));
  bin('curl', "echo 'packager-status:running'");
  bin('lsof', `for p in $(cat "$T/lsof.busy" 2>/dev/null); do [[ " $* " == *":$p "* ]] && exit 0; done\nexit 1`);
  bin(
    'pgrep',
    `if [ "$1" = -f ]; then
  name="\${@: -1}"; name="\${name#"(-avd |@)"}"; name="\${name%"( |\\$)"}"
  grep -qx -- "$name" "$T/busy" 2>/dev/null && exit 0
  [ -f "$T/found/$name" ] && { cat "$T/found/$name"; exit 0; }
  exit 1
fi
[ "$1" = -P ] && [ "$#" -eq 2 ] && exec /usr/bin/pgrep "$@"
exit 1`,
  );
  bin('ps', `grep -qx -- "\${@: -1}" "$T/ps.empty" 2>/dev/null && exit 1\nexec /bin/ps "$@"`, false);
  bin(
    'magick',
    `if [ "$1" = identify ]; then printf '780x1688'; else echo '1 0A0A0C 1 0A0A0C'; fi`,
  );
  bin('sleep', 'exec /bin/sleep 0.05', false);
}

beforeEach(() => {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'render-test-')));
  t = { T, procs: [], repo: path.join(T, 'repo'), locks: path.join(T, 'home/.cache/healthdashboard-render') };
  t.runs = path.join(t.locks, 'runs');
  makeStubs(T);
  fs.mkdirSync(path.join(T, 'emu'));
  fs.mkdirSync(path.join(T, 'found'));
  fs.mkdirSync(path.join(T, 'home', IMAGE_DIR), { recursive: true });
  write(path.join(t.repo, 'package-lock.json'), '{"lock":1}\n');
  write(path.join(t.repo, 'app.json'), '{"expo":{}}\n');
  write(path.join(t.repo, '.maestro/visual/today.yaml'), 'appId: x\n');
  write(path.join(t.repo, '.maestro/visual/smoke.yaml'), 'appId: x\n');
  write(path.join(T, 'fake.apk'), 'apk\n');
  execFileSync('/usr/bin/git', ['init', '-q', t.repo], { env: env() });
});

// Every process a test starts leads its own group, so only those groups are signalled.
afterEach(() => {
  for (const p of t.procs) {
    try {
      process.kill(-p.pid, 'SIGKILL');
    } catch {}
  }
  fs.rmSync(t.T, { recursive: true, force: true });
});

function env(extra = {}) {
  return {
    HOME: path.join(t.T, 'home'),
    PATH: [path.join(t.T, 'bin'), ...SYSTEM_PATH].join(':'),
    JAVA_HOME: path.join(t.T, 'java'),
    ...extra,
  };
}

function track(child) {
  t.procs.push(child);
  child.done = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  return child;
}

function within(promise, ms, what) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${what}\n${read(path.join(t.T, 'calls.log')).slice(-2000)}`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

let runCount = 0;

// Output goes to files: a surviving stub would hold a pipe open.
function start(args, extra) {
  const base = path.join(t.T, `run${++runCount}`);
  const out = fs.openSync(`${base}.out`, 'w');
  const err = fs.openSync(`${base}.err`, 'w');
  const child = track(spawn('/bin/bash', [RENDER, ...args], { cwd: t.repo, env: env(extra), stdio: ['ignore', out, err], detached: true }));
  fs.closeSync(out);
  fs.closeSync(err);
  child.result = child.done.then((r) => ({ ...r, stdout: read(`${base}.out`), stderr: read(`${base}.err`) }));
  return child;
}

const run = (args, extra, ms = 45000) => within(start(args, extra).result, ms, `render ${args.join(' ')}`);

function helper(file = '/bin/sleep', args = ['600']) {
  return track(spawn(file, args, { stdio: 'ignore', detached: true }));
}

function deadPid() {
  const p = helper();
  p.kill('SIGKILL');
  return p.done.then(() => p.pid);
}

async function until(pred, what, ms = 30000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error(`never: ${what}\n${read(path.join(t.T, 'calls.log')).slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const gone = (pid) => until(() => !alive(pid), `pid ${pid} gone`, 5000);

function lstart(pid) {
  const out = execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { env: { LC_ALL: 'C', TZ: 'UTC' }, encoding: 'utf8' });
  return out.replace(/ +/g, ' ').trim();
}

const setMode = (name, value) => write(path.join(t.T, `${name}.mode`), `${value}\n`);
const setAvds = (...names) => write(path.join(t.T, 'avds'), names.map((n) => `${n}\n`).join(''));
const avds = () => read(path.join(t.T, 'avds')).split('\n').filter(Boolean);
const calls = (prefix = '') => read(path.join(t.T, 'calls.log')).split('\n').filter((l) => l && l.startsWith(prefix));
const clearCalls = () => fs.rmSync(path.join(t.T, 'calls.log'), { force: true });
const launches = () => calls('emulator -avd ');
const emulatorPids = () => read(path.join(t.T, 'emulator.pids')).split('\n').filter(Boolean).map(Number);
const pidIn = (file) => Number(read(path.join(t.T, file)).trim());
const records = () => list(t.runs);
const locks = () => list(t.locks).filter((n) => n.includes('.lock'));

function apkPath() {
  const hash = crypto
    .createHash('sha256')
    .update(read(path.join(t.repo, 'package-lock.json')) + read(path.join(t.repo, 'app.json')))
    .digest('hex');
  return path.join(t.repo, '.claude/adw/visual', `apk-${hash}.apk`);
}

async function seed() {
  const r = await run(['--install', path.join(t.T, 'fake.apk')]);
  expect(r.code).toBe(0);
  clearCalls();
}

function launched() {
  const lines = launches();
  expect(lines).toHaveLength(1);
  const [, avd] = lines[0].match(/-avd (\S+)/);
  const [, port] = lines[0].match(/-port (\d+)/);
  expect(PORTS).toContain(Number(port));
  return { avd, port: Number(port), line: lines[0] };
}

async function expectNothingLeft() {
  for (const pid of emulatorPids()) await gone(pid);
  expect(avds().filter((n) => n.startsWith('render-'))).toEqual([]);
  expect(records()).toEqual([]);
  expect(fs.existsSync(t.runs) ? fs.readdirSync(t.runs, { withFileTypes: true }) : []).toEqual([]);
  expect(locks()).toEqual([]);
}

// A hand-written ownership record, as a run that died without cleanup would leave it.
function record({ ownerPid, owner = OLD_START, avd = 'render-1-2', port = 5582, created = false, emu, children }) {
  const name = `${ownerPid}-abcdefgh`;
  const dir = path.join(t.runs, name);
  fs.mkdirSync(dir, { recursive: true });
  if (owner !== null) write(path.join(dir, 'owner'), owner === '' ? '' : `${owner}\n`);
  write(path.join(dir, 'avd'), `${avd}\n`);
  write(path.join(dir, 'port'), `${port}\n`);
  if (created) write(path.join(dir, 'created'), '');
  if (emu) write(path.join(dir, 'emu'), `${emu.pid} ${emu.start ?? lstart(emu.pid)}\n`);
  if (children) write(path.join(dir, 'children'), children.map((c) => `${c.pid} ${c.start ?? lstart(c.pid)}\n`).join(''));
  return dir;
}

const console_ = (port, pid, avd) => write(path.join(t.T, 'emu', String(port)), `${pid} ${avd}\n`);
const snapshotDir = (dir) => list(dir).sort().map((f) => `${f}=${read(path.join(dir, f))}`);

describe('AVD choice', () => {
  it('AC 1: leaves a running Pixel_8 alone and talks only to its own serial', async () => {
    setAvds('Pixel_8', 'Medium_Phone');
    const owners = helper();
    console_(5554, owners.pid, 'Pixel_8');
    write(path.join(t.T, 'busy'), 'Pixel_8\n');
    await seed();
    const r = await run(['today']);
    expect(r.code).toBe(0);
    const { avd, port } = launched();
    expect(avd).toBe('Medium_Phone');
    const adb = calls('adb ');
    expect(adb.length).toBeGreaterThan(0);
    expect(adb.filter((l) => !l.startsWith(`adb -s emulator-${port} `))).toEqual([]);
    expect(calls('adb devices')).toEqual([]);
    expect(alive(owners.pid)).toBe(true);
  });

  it('AC 2: boots a stopped Pixel_8 read-only, renders, closes it and keeps the AVD', async () => {
    setAvds('Medium_Phone', 'Pixel_8');
    await seed();
    const r = await run(['today']);
    expect(r.stderr).toBe('');
    expect(r.code).toBe(0);
    const { avd, port, line } = launched();
    expect(avd).toBe('Pixel_8');
    expect(line).toBe(`emulator -avd Pixel_8 -port ${port} -memory 2048 -no-snapshot -no-boot-anim -read-only`);
    expect(r.stdout).toContain('render today → .cache/visual/today.png');
    expect(calls(`adb -s emulator-${port} uninstall dev.practice.healthdashboard`)).toHaveLength(1);
    expect(calls(`adb -s emulator-${port} install ${apkPath()}`)).toHaveLength(1);
    expect(calls(`adb -s emulator-${port} emu kill`)).toHaveLength(1);
    expect(emulatorPids()).toHaveLength(1);
    expect(calls('avdmanager delete')).toEqual([]);
    expect(avds()).toContain('Pixel_8');
    await expectNothingLeft();
  });

  it('takes the next port when something listens on the first one', async () => {
    setAvds('Pixel_8');
    write(path.join(t.T, 'lsof.busy'), '5573\n');
    await seed();
    expect((await run(['today'])).code).toBe(0);
    expect(launched().port).toBe(5574);
  });

  it.each([[['Small_Phone']], [['Small_Phone', 'render-1-2']]])('AC 3: never boots Small_Phone or a render AVD (%j)', async (names) => {
    setAvds(...names);
    await seed();
    expect((await run(['today'])).code).toBe(0);
    expect(launched().avd).toMatch(/^render-\d+-\d+$/);
    expect(launched().avd).not.toBe('render-1-2');
    expect(avds()).toEqual(names);
  });

  it('ignores emulator log noise in the AVD list', async () => {
    setAvds('INFO | Storing crashdata in /tmp/x');
    await seed();
    expect((await run(['today'])).code).toBe(0);
    expect(launched().avd).toMatch(/^render-\d+-\d+$/);
  });

  it('AC 4: creates a render AVD, runs smoke first, then closes and deletes it', async () => {
    setAvds('Pixel_8');
    write(path.join(t.T, 'busy'), 'Pixel_8\n');
    await seed();
    const r = await run(['today']);
    expect(r.code).toBe(0);
    const { avd, line } = launched();
    expect(avd).toMatch(/^render-\d+-\d+$/);
    expect(line).not.toContain('-read-only');
    expect(calls('avdmanager create')).toEqual([`avdmanager create avd -n ${avd} -k ${IMAGE} -d pixel_8`]);
    expect(calls('maestro ').map((l) => l.split(' ').pop())).toEqual(['.maestro/visual/smoke.yaml', '.maestro/visual/today.yaml']);
    expect(calls('avdmanager delete')).toEqual([`avdmanager delete avd -n ${avd}`]);
    expect(avds()).toEqual(['Pixel_8']);
    await expectNothingLeft();
  });

  it('AC 5: exits 3 naming a missing system image, and downloads nothing', async () => {
    setAvds();
    await seed();
    fs.rmSync(path.join(t.T, 'home', IMAGE_DIR), { recursive: true });
    const r = await run(['today']);
    expect(r.code).toBe(3);
    expect(r.stderr).toContain('system-images/android-34/google_apis_playstore/arm64-v8a');
    expect(calls('avdmanager')).toEqual([]);
    expect(launches()).toEqual([]);
    await expectNothingLeft();
  });
});

describe('APK cache', () => {
  it.each([
    ['nothing cached, a stopped AVD', ['Pixel_8'], false],
    ['nothing cached, no AVD', [], false],
    ['a cache for another native hash', ['Pixel_8'], true],
  ])('AC 6: exits 4 before booting (%s)', async (_, names, stale) => {
    setAvds(...names);
    if (stale) {
      await seed();
      write(path.join(t.repo, 'package-lock.json'), '{"lock":2}\n');
    }
    const r = await run(['today']);
    expect(r.code).toBe(4);
    expect(r.stderr).toContain('no cached debug app');
    expect(launches()).toEqual([]);
    expect(calls('avdmanager')).toEqual([]);
    await expectNothingLeft();
  });

  it('AC 7: --install only writes the cache file', async () => {
    setAvds('Pixel_8');
    const r = await run(['--install', path.join(t.T, 'fake.apk')]);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe(apkPath());
    expect(read(apkPath())).toBe('apk\n');
    expect(list(path.dirname(apkPath())).sort()).toEqual(['.gitignore', path.basename(apkPath())]);
    expect(calls('adb')).toEqual([]);
    expect(calls('emulator')).toEqual([]);
  });

  it.each([
    ['--boot', ['--boot'], 'usage:'],
    ['no argument', [], 'usage:'],
    ['a missing APK', ['--install', 'nope.apk'], 'no APK nope.apk'],
  ])('AC 7: exits 2 for %s', async (_, args, message) => {
    setAvds('Pixel_8');
    const r = await run(args);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain(message);
    expect(calls('adb')).toEqual([]);
    expect(calls('emulator')).toEqual([]);
  });
});

describe('failures and interrupts', () => {
  it.each([
    ['a failing flow', 'flow', 'fail', 5, {}],
    ['a failing install', 'install', 'fail', 4, {}],
    ['a boot that never completes', 'boot', '0', 3, { RENDER_BOOT_SECONDS: '2' }],
    ['an emulator that dies at once', 'emu', 'die', 3, {}],
  ])('AC 8: %s leaves nothing behind', async (_, name, value, code, extra) => {
    setAvds();
    await seed();
    setMode(name, value);
    const r = await run(['today'], extra);
    expect(r.code).toBe(code);
    expect(r.stderr).toContain('render:');
    expect(emulatorPids()).toHaveLength(1);
    expect(calls('avdmanager delete')).toHaveLength(1);
    await expectNothingLeft();
  });

  it.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129],
  ])('AC 9: %s while maestro hangs exits %i and cleans up', async (signal, code) => {
    setAvds();
    await seed();
    setMode('flow', 'hang');
    const child = start(['today']);
    await until(() => pidIn('maestro.pid') > 0, 'maestro running');
    child.kill(signal);
    expect((await within(child.result, 15000, 'exit after signal')).code).toBe(code);
    await gone(pidIn('maestro.pid'));
    await gone(pidIn('metro.pid'));
    await expectNothingLeft();
  });

  it('AC 12: gives maestro a driver port 2000 above the emulator port', async () => {
    setAvds('Pixel_8');
    await seed();
    expect((await run(['today'])).code).toBe(0);
    const { port } = launched();
    expect(calls('maestro ')).toEqual([`maestro --device emulator-${port} test --driver-host-port ${port + 2000} .maestro/visual/today.yaml`]);
  });

  it('AC 15: SIGTERM during an unfinished boot exits 143 and leaves nothing', async () => {
    setAvds();
    await seed();
    setMode('boot', '0');
    const child = start(['today'], { RENDER_BOOT_SECONDS: '60' });
    await until(() => calls('adb ').some((l) => l.includes('getprop')), 'boot polling');
    child.kill('SIGTERM');
    expect((await within(child.result, 15000, 'exit after signal')).code).toBe(143);
    expect(emulatorPids()).toHaveLength(1);
    await expectNothingLeft();
  });

  it('AC 19: a hanging getprop ends the run at the boot limit', async () => {
    setAvds();
    await seed();
    setMode('boot', 'hang');
    const began = Date.now();
    const r = await run(['today'], { RENDER_ADB_SECONDS: '2', RENDER_BOOT_SECONDS: '3' });
    expect(r.code).toBe(3);
    // 3 s boot limit plus one 2 s adb limit, with room for teardown on a loaded machine.
    expect(Date.now() - began).toBeLessThan(12000);
    await gone(pidIn('getprop.pid'));
    await expectNothingLeft();
  });

  it('AC 19: SIGTERM during a hanging getprop exits 143 and leaves nothing', async () => {
    setAvds();
    await seed();
    setMode('boot', 'hang');
    const child = start(['today'], { RENDER_ADB_SECONDS: '2', RENDER_BOOT_SECONDS: '60' });
    await until(() => pidIn('getprop.pid') > 0, 'getprop hanging');
    child.kill('SIGTERM');
    expect((await within(child.result, 15000, 'exit after signal')).code).toBe(143);
    await gone(pidIn('getprop.pid'));
    await expectNothingLeft();
  });

  const childLine = (pid) => records().some((r) => read(path.join(t.runs, r, 'children')).split('\n').some((l) => l.startsWith(`${pid} `)));

  it('AC 16: after SIGKILL during a flow, the next render stops maestro and Metro', async () => {
    setAvds('Pixel_8');
    await seed();
    setMode('flow', 'hang');
    const child = start(['today']);
    await until(() => pidIn('maestro.pid') > 0 && childLine(pidIn('maestro.pid')), 'maestro recorded');
    const maestro = pidIn('maestro.pid');
    const metro = pidIn('metro.pid');
    child.kill('SIGKILL');
    await within(child.done, 5000, 'killed');
    expect(alive(maestro)).toBe(true);
    expect(alive(metro)).toBe(true);
    setMode('flow', 'pass');
    expect((await run(['today'])).code).toBe(0);
    await gone(maestro);
    await gone(metro);
    await expectNothingLeft();
  });

  it('AC 16: after SIGKILL during avdmanager create, the next render stops it', async () => {
    setAvds();
    await seed();
    setMode('create', 'hang');
    const child = start(['today']);
    await until(() => pidIn('create.pid') > 0 && records().some((r) => read(path.join(t.runs, r, 'children')) !== ''), 'create recorded');
    const create = pidIn('create.pid');
    child.kill('SIGKILL');
    await within(child.done, 5000, 'killed');
    expect(alive(create)).toBe(true);
    setAvds('Pixel_8');
    expect((await run(['today'])).code).toBe(0);
    await gone(create);
    await expectNothingLeft();
  });

  it('AC 16: does not signal a recorded child that has another start time', async () => {
    setAvds('Pixel_8');
    await seed();
    const other = helper();
    const dir = record({ ownerPid: await deadPid(), avd: 'Medium_Phone', children: [{ pid: other.pid, start: OLD_START }] });
    expect((await run(['today'])).code).toBe(0);
    expect(fs.existsSync(dir)).toBe(false);
    expect(alive(other.pid)).toBe(true);
  });

  it('AC 17: the record is published, with owner, avd and port, before anything starts', async () => {
    setAvds();
    await seed();
    const child = start(['today']);
    expect((await within(child.result, 45000, 'render')).code).toBe(0);
    const snaps = read(path.join(t.T, 'snap.log')).split('\n').filter(Boolean).map((l) => l.trim().split(' '));
    expect(snaps.map((s) => s[0])).toEqual(['create', 'emulator']);
    for (const [, name, ...files] of snaps) {
      expect(name).toMatch(new RegExp(`^${child.pid}-[A-Za-z0-9]{8}$`));
      expect(files).toEqual(expect.arrayContaining(['owner', 'avd', 'port']));
    }
  });
});

describe('sweep', () => {
  it('AC 10: closes and deletes what a dead owner left', async () => {
    setAvds('Pixel_8', 'render-1-2');
    await seed();
    const emu = helper();
    console_(5582, emu.pid, 'render-1-2');
    const dir = record({ ownerPid: await deadPid(), created: true, emu });
    expect((await run(['today'])).code).toBe(0);
    expect(calls('adb -s emulator-5582 emu kill')).toHaveLength(1);
    expect(calls('avdmanager delete')).toEqual(['avdmanager delete avd -n render-1-2']);
    await gone(emu.pid);
    expect(fs.existsSync(dir)).toBe(false);
    expect(avds()).toEqual(['Pixel_8']);
  });

  it('AC 10: sweeps a record whose owner pid now has another start time', async () => {
    setAvds('Pixel_8');
    await seed();
    const reused = helper();
    const dir = record({ ownerPid: reused.pid, avd: 'Medium_Phone' });
    expect((await run(['today'])).code).toBe(0);
    expect(fs.existsSync(dir)).toBe(false);
    expect(alive(reused.pid)).toBe(true);
  });

  async function expectUntouched(ownerPid, owner) {
    setAvds('Pixel_8', 'render-3-4');
    await seed();
    const emu = helper();
    console_(5584, emu.pid, 'render-3-4');
    const dir = record({ ownerPid, owner, avd: 'render-3-4', port: 5584, created: true, emu });
    const before = snapshotDir(dir);
    expect((await run(['today'])).code).toBe(0);
    expect(snapshotDir(dir)).toEqual(before);
    expect(alive(emu.pid)).toBe(true);
    expect(calls('adb -s emulator-5584')).toEqual([]);
    expect(calls('avdmanager delete')).toEqual([]);
  }

  it('AC 10: leaves a record with a live owner alone', async () => {
    const owner = helper();
    await expectUntouched(owner.pid, lstart(owner.pid));
  });

  it.each([
    ['the owner file is missing', null, false],
    ['the owner file is empty', '', false],
    ['ps prints nothing for the owner', OLD_START, true],
  ])('AC 14: leaves a live pid alone when %s', async (_, owner, psEmpty) => {
    const live = helper();
    if (psEmpty) write(path.join(t.T, 'ps.empty'), `${live.pid}\n`);
    await expectUntouched(live.pid, owner);
  });

  it('AC 11: does not signal an emulator pid that has another start time', async () => {
    setAvds('Pixel_8', 'render-1-2');
    await seed();
    const other = helper();
    console_(5582, other.pid, 'render-1-2');
    const dir = record({ ownerPid: await deadPid(), created: true, emu: { pid: other.pid, start: OLD_START } });
    expect((await run(['today'])).code).toBe(0);
    expect(alive(other.pid)).toBe(true);
    expect(calls('adb -s emulator-5582 emu kill')).toEqual([]);
    expect(calls('avdmanager delete')).toEqual(['avdmanager delete avd -n render-1-2']);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it.each([
    ['our flags on the recorded port', ['-avd', 'Pixel_8', '-port', '5572', '-read-only'], false, true],
    ['no -read-only', ['-avd', 'Pixel_8', '-port', '5572'], false, false],
    ['another port', ['-avd', 'Pixel_8', '-port', '5574', '-read-only'], false, false],
    ['a port a live record holds', ['-avd', 'Pixel_8', '-port', '5572', '-read-only'], true, false],
  ])('AC 15: with no emu file, a process with %s', async (_, flags, held, stopped) => {
    setAvds('Medium_Phone');
    await seed();
    const proc = helper('/bin/bash', ['-c', '/bin/sleep 600; :', 'fake', ...flags]);
    write(path.join(t.T, 'found', 'Pixel_8'), `${proc.pid}\n`);
    const dir = record({ ownerPid: await deadPid(), avd: 'Pixel_8', port: 5572 });
    if (held) {
      const owner = helper();
      record({ ownerPid: owner.pid, owner: lstart(owner.pid), avd: 'Pixel_8', port: 5572 });
    }
    expect((await run(['today'])).code).toBe(0);
    expect(fs.existsSync(dir)).toBe(false);
    if (stopped) await gone(proc.pid);
    else expect(alive(proc.pid)).toBe(true);
  });

  it('AC 18: keeps the record when the AVD list cannot be read', async () => {
    setAvds('render-1-2');
    await seed();
    const dir = record({ ownerPid: await deadPid(), created: true });
    setMode('list', 'fail');
    const r = await run(['today']);
    expect(r.stderr).toContain('could not delete AVD render-1-2');
    expect(fs.existsSync(dir)).toBe(true);
  });

  it('AC 20: sends no emu kill when the console names another AVD', async () => {
    setAvds('Pixel_8');
    await seed();
    const emu = helper();
    const other = helper();
    console_(5582, other.pid, 'Other_AVD');
    const dir = record({ ownerPid: await deadPid(), avd: 'Medium_Phone', emu });
    expect((await run(['today'])).code).toBe(0);
    expect(calls('adb -s emulator-5582 emu kill')).toEqual([]);
    expect(alive(other.pid)).toBe(true);
    await gone(emu.pid);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it.each([
    ['the marker but no render- name', 'Medium_Phone', true],
    ['a render- name but no marker', 'render-5-6', false],
  ])('AC 20: deletes no AVD for a record with %s', async (_, avd, created) => {
    setAvds('Pixel_8', avd);
    await seed();
    const dir = record({ ownerPid: await deadPid(), avd, created });
    expect((await run(['today'])).code).toBe(0);
    expect(calls('avdmanager delete')).toEqual([]);
    expect(fs.existsSync(dir)).toBe(false);
    expect(avds()).toContain(avd);
  });

  it('AC 20: keeps a record whose delete failed and finishes it on the next render', async () => {
    setAvds('Pixel_8', 'render-9-9');
    await seed();
    const dir = record({ ownerPid: await deadPid(), avd: 'render-9-9', created: true });
    setMode('delete', 'fail');
    expect((await run(['today'])).code).toBe(0);
    expect(fs.existsSync(dir)).toBe(true);
    setMode('delete', 'ok');
    clearCalls();
    expect((await run(['today'])).code).toBe(0);
    expect(calls('avdmanager delete')).toEqual(['avdmanager delete avd -n render-9-9']);
    expect(fs.existsSync(dir)).toBe(false);
    await expectNothingLeft();
  });

  it('AC 20: stops a created AVD process that only pgrep knows', async () => {
    setAvds('Pixel_8', 'render-9-9');
    await seed();
    const proc = helper();
    write(path.join(t.T, 'found', 'render-9-9'), `${proc.pid}\n`);
    record({ ownerPid: await deadPid(), avd: 'render-9-9', created: true });
    expect((await run(['today'])).code).toBe(0);
    await gone(proc.pid);
    await expectNothingLeft();
  });

  it('AC 21: a live run survives a render under another time zone and locale', async () => {
    setAvds('Pixel_8', 'Medium_Phone');
    await seed();
    setMode('flow', 'hang');
    const first = start(['today'], { TZ: 'Pacific/Auckland', LANG: 'de_DE.UTF-8' });
    await until(() => pidIn('maestro.pid') > 0, 'maestro running');
    const maestro = pidIn('maestro.pid');
    const [dirName] = records();
    const dir = path.join(t.runs, dirName);
    await until(() => read(path.join(dir, 'children')).includes(`${maestro} `), 'maestro recorded');
    const [emu] = emulatorPids();
    const { port } = launched();
    const before = snapshotDir(dir);
    setMode('flow', 'pass');
    clearCalls();
    const second = await run(['today'], { VISUAL_PORT: '8092', TZ: 'America/New_York', LANG: 'fr_FR.UTF-8' });
    expect(second.code).toBe(0);
    expect(snapshotDir(dir)).toEqual(before);
    expect(records()).toEqual([dirName]);
    expect(alive(emu)).toBe(true);
    expect(alive(maestro)).toBe(true);
    expect(calls(`adb -s emulator-${port} `)).toEqual([]);
    first.kill('SIGTERM');
    expect((await within(first.result, 15000, 'exit after signal')).code).toBe(143);
    await expectNothingLeft();
  });
});

describe('AC 13: the docs describe the new behaviour', () => {
  const squash = (s) => s.replace(/\s+/g, ' ');
  const section = (file, heading) => {
    const text = fs.readFileSync(path.join(R, file), 'utf8');
    const from = text.indexOf(`\n## ${heading} `);
    expect(from).toBeGreaterThanOrEqual(0);
    const to = text.indexOf('\n## ', from + 1);
    return squash(text.slice(from, to < 0 ? undefined : to));
  };
  const check = (text, present, absent) => {
    expect(present.filter((s) => !text.includes(s))).toEqual([]);
    expect(absent.filter((s) => text.includes(s))).toEqual([]);
  };

  it('build.md §23', () => {
    check(
      section('.claude/adw/profile/build.md', '§23'),
      ['Never uses a running emulator or a phone', 'only fills that cache', 'maestro host port = emulator port + 2000', '129/130/143 interrupted', 'against stubbed tools only'],
      ['--boot', 'free emulator', 'free means', 'stale-build warning', 'restores the emulator', 'restored after', 'but no test there reads'],
    );
  });

  it('shared.md §4', () => {
    check(
      section('.claude/adw/profile/shared.md', '§4'),
      ['No device is needed', '-PreactNativeArchitectures=arm64-v8a', 'render.sh --install'],
      ['--boot', 'free emulator', 'ro.product.cpu.abi', 'stamp'],
    );
  });

  it('shared.md §18', () => {
    check(section('.claude/adw/profile/shared.md', '§18'), ['apk-<native hash>.apk', 'healthdashboard-render/runs', '`render-*` AVD'], ['devbuild-<avd>.txt']);
  });

  it('README.md', () => {
    check(squash(fs.readFileSync(path.join(R, 'README.md'), 'utf8')), ['starts its own Android emulator', 'cached debug build'], ['free Android emulator']);
  });
});
