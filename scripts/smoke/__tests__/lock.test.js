/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const SMOKE = path.join(__dirname, '..', 'smoke.sh');

let home;
let stubs;
beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'smokehome-')));
  stubs = fs.mkdtempSync(path.join(os.tmpdir(), 'smokestub-'));
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(stubs, { recursive: true, force: true });
});

function env(extra = {}) {
  return { ...process.env, SMOKE_HOME: home, SMOKE_MAIN: home, SMOKE_ADB: '/usr/bin/true', SMOKE_XCRUN: '/usr/bin/true', ...extra };
}

function sh(args, extra) {
  return spawnSync('bash', [SMOKE, ...args], { env: env(extra), encoding: 'utf8' });
}

function shAsync(args, extra) {
  return new Promise((resolve) => {
    const p = spawn('bash', [SMOKE, ...args], { env: env(extra) });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (status) => resolve({ status, stdout: out }));
  });
}

function writeHolder(holder, epoch, pid) {
  fs.mkdirSync(path.join(home, 'lock'), { recursive: true });
  fs.writeFileSync(path.join(home, 'lock', 'holder'), `${holder} ${epoch} ${pid}\n`);
}

const now = () => Math.floor(Date.now() / 1000);
const lstart = (pid) => execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, encoding: 'utf8' }).trim().replace(/\s+/g, ' ');
// A killed child stays a zombie until node reaps it: count it as gone.
const alive = (pid) => {
  const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  const st = r.stdout.trim();
  return st !== '' && !st.startsWith('Z');
};

function makeRunDir(name, pids = []) {
  const run = path.join(home, 'runs', name);
  fs.mkdirSync(path.join(run, 'ctl'), { recursive: true });
  fs.mkdirSync(path.join(run, 'in'), { recursive: true });
  fs.writeFileSync(path.join(run, 'ctl', 'state'), 'walk\n');
  fs.writeFileSync(path.join(run, 'in', 'devices.txt'), 'android-small\n');
  fs.writeFileSync(path.join(run, 'ctl', 'pids'), pids.map(([p, ls, label]) => `${p} ${ls} ${label}\n`).join(''));
  return run;
}

function sleeper() {
  const p = spawn('sleep', ['600'], { detached: true, stdio: 'ignore' });
  p.unref();
  return p.pid;
}

describe('AC 3 lock', () => {
  it('prints taken, held by and released exactly', () => {
    const t = sh(['lock', 'take', 'run-a']);
    expect(t.status).toBe(0);
    expect(t.stdout).toMatch(/^adw-lock: taken \d+\n$/);
    const h = sh(['lock', 'take', 'run-b']);
    expect(h.status).toBe(3);
    expect(h.stdout).toMatch(/^adw-lock: held by run-a since \d+\n$/);
    const bad = sh(['lock', 'release', 'run-b']);
    expect(bad.status).toBe(1);
    const r = sh(['lock', 'release', 'run-a']);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('adw-lock: released\n');
    expect(fs.existsSync(path.join(home, 'lock'))).toBe(false);
  });

  it('takes over a lock whose pid is dead', () => {
    writeHolder('old', 100, 999999);
    const t = sh(['lock', 'take', 'new']);
    expect(t.status).toBe(0);
    expect(t.stdout).toMatch(/^adw-lock: stale old since 100 — cleared\nadw-lock: taken \d+\n$/);
  });

  it('takes over a pid-less lock older than Max minutes', () => {
    writeHolder('old', now() - 91 * 60, '-');
    expect(sh(['lock', 'take', 'new']).status).toBe(0);
  });

  it('keeps a fresh pid-less lock', () => {
    writeHolder('old', now() - 60, '-');
    expect(sh(['lock', 'take', 'new']).status).toBe(3);
  });

  it('keeps a fresh lock whose holder file is still empty', () => {
    fs.mkdirSync(path.join(home, 'lock'));
    fs.writeFileSync(path.join(home, 'lock', 'holder'), '');
    expect(sh(['lock', 'take', 'new']).status).toBe(3);
  });

  it('takes over a lock with no holder file', () => {
    fs.mkdirSync(path.join(home, 'lock'));
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(path.join(home, 'lock'), old, old);
    const t = sh(['lock', 'take', 'new']);
    expect(t.status).toBe(0);
    expect(t.stdout).toMatch(/adw-lock: stale - since - — cleared/);
  });

  it('leaves one holder after two concurrent takeovers', async () => {
    writeHolder('old', 100, 999999);
    const [a, b] = await Promise.all([shAsync(['lock', 'take', 'x']), shAsync(['lock', 'take', 'y'])]);
    const taken = [a, b].filter((r) => /adw-lock: taken/.test(r.stdout));
    const held = [a, b].filter((r) => /adw-lock: held by/.test(r.stdout));
    expect(taken).toHaveLength(1);
    expect(held).toHaveLength(1);
    expect(held[0].status).toBe(3);
    const holder = fs.readFileSync(path.join(home, 'lock', 'holder'), 'utf8').split(' ')[0];
    expect(holder).toBe(taken[0] === a ? 'x' : 'y');
  });

  it('a stale takeover releases the dead run and kills its recorded pids', () => {
    const p = sleeper();
    const run = makeRunDir('dead-run', [[p, lstart(p), 'metro']]);
    writeHolder('dead-run', 100, 999999);
    expect(sh(['lock', 'take', 'new']).status).toBe(0);
    expect(fs.existsSync(path.join(run, 'released'))).toBe(true);
    const end = Date.now() + 5000;
    while (alive(p) && Date.now() < end) execFileSync('sleep', ['0.1']);
    expect(alive(p)).toBe(false);
  });

  it('does not kill a pid whose lstart differs', () => {
    const p = sleeper();
    makeRunDir('dead-run', [[p, 'Mon Jan 1 00:00:00 2001', 'metro']]);
    writeHolder('dead-run', 100, 999999);
    expect(sh(['lock', 'take', 'new']).status).toBe(0);
    expect(alive(p)).toBe(true);
    process.kill(p);
  });
});

describe('AC 3 abandon', () => {
  it('prints no run with no argument or an unknown run', () => {
    for (const args of [['abandon'], ['abandon', '/nonexistent']]) {
      const r = sh(args);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('abandon: no run\n');
    }
  });

  it('releases once when called twice', () => {
    const run = makeRunDir('r1');
    writeHolder('r1', now(), '-');
    const a = sh(['abandon', run]);
    expect(a.status).toBe(0);
    expect(a.stdout).toBe(`abandon: ${run} last state walk\n`);
    expect(fs.existsSync(path.join(run, 'released'))).toBe(true);
    expect(fs.existsSync(path.join(home, 'lock'))).toBe(false);
    const res = fs.readFileSync(path.join(run, 'result.md'), 'utf8');
    expect(res.split('\n')[0]).toBe('verdict: not run — walk: abandoned');
    const b = sh(['abandon', run]);
    expect(b.status).toBe(0);
    expect(fs.readFileSync(path.join(run, 'ctl', 'release.log'), 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('releases once when two abandons race', async () => {
    const run = makeRunDir('r2');
    writeHolder('r2', now(), '-');
    await Promise.all([shAsync(['abandon', run]), shAsync(['abandon', run]), shAsync(['abandon', run])]);
    expect(fs.readFileSync(path.join(run, 'ctl', 'release.log'), 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('never releases a lock held by another run', () => {
    const run = makeRunDir('r3');
    writeHolder('newer', now(), '-');
    sh(['abandon', run]);
    expect(fs.readFileSync(path.join(home, 'lock', 'holder'), 'utf8')).toMatch(/^newer /);
  });

  it('abandon while the run releases itself: released once', async () => {
    const run = makeRunDir('r4');
    writeHolder('r4', now(), '-');
    await Promise.all([shAsync(['release-run', run]), shAsync(['abandon', run])]);
    expect(fs.readFileSync(path.join(run, 'ctl', 'release.log'), 'utf8').trim().split('\n')).toHaveLength(1);
    expect(fs.existsSync(path.join(run, 'released'))).toBe(true);
  });
});

describe('AC 6 floor', () => {
  function stub(name, body) {
    const f = path.join(stubs, name);
    fs.writeFileSync(f, `#!/bin/bash\n${body}\n`);
    fs.chmodSync(f, 0o755);
    return f;
  }
  const vm = (freePages) =>
    stub(
      'vm_stat',
      `cat <<'EOF'
Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               ${freePages}.
Pages active:                                 848309.
Pages inactive:                               0.
Pages speculative:                              0.
Pages purgeable:                               0.
EOF`,
    );
  const ps = (lines) => stub('ps', `printf '%s\\n' ${lines.map((l) => `'${l}'`).join(' ')}`);
  const fenv = (v, p) => ({ SMOKE_VM_STAT: v, SMOKE_PS: p, SMOKE_FLOOR_GAP: '0' });

  it('passes with memory and idle builders', () => {
    const r = sh(['floor'], fenv(vm(1000000), ps([' 1.0 /usr/bin/java GradleDaemon', ' 0.0 /bin/zsh'])));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('floor: ok\n');
  });

  it('fails with low memory', () => {
    const r = sh(['floor'], fenv(vm(1000), ps([' 0.0 /bin/zsh'])));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^floor: free memory /);
  });

  it('fails with a busy KotlinCompileDaemon', () => {
    const r = sh(['floor'], fenv(vm(1000000), ps([' 85.0 /usr/bin/java org.jetbrains.kotlin.daemon.KotlinCompileDaemon'])));
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('floor: KotlinCompileDaemon busy\n');
  });
});
