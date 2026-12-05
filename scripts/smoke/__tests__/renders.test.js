/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { place, appKeysDiff } = require('../renders');

const CLI = path.join(__dirname, '..', 'renders.js');
const A = 'android-small';
const I = 'iphone-smoke';
const BOTH = [A, I];

function env({ files = {}, exists = [], diff = [] } = {}) {
  return {
    read: (p) => (p in files ? files[p] : p.startsWith('src/gone') ? null : 'export const x = 1;\n'),
    exists: (p) => exists.includes(p) || p in files,
    appJsonDiff: () => diff,
  };
}

describe('AC 2 place', () => {
  it('does not print a plain screen file walked on both devices', () => {
    expect(place(['src/features/scores/components/scores-screen.tsx'], BOTH, env())).toEqual([]);
  });

  it('prints the health connect source (fake source runs)', () => {
    expect(place(['src/shared/health/health-connect-source.ts'], BOTH, env())).toEqual(['src/shared/health/health-connect-source.ts']);
    expect(place(['src/shared/health/healthkit-mapper.ts'], [I], env())).toEqual(['src/shared/health/healthkit-mapper.ts']);
  });

  it('prints tests', () => {
    expect(place(['src/x.test.tsx', 'src/a/__tests__/b.ts'], BOTH, env())).toEqual(['src/x.test.tsx', 'src/a/__tests__/b.ts']);
  });

  it('prints an .ios. file for android-small only', () => {
    const f = 'src/shared/health/create-health-repository.ios.ts';
    expect(place([f], [A], env())).toEqual([f]);
    expect(place([f], BOTH, env())).toEqual([]);
  });

  it('prints an .android. file for iphone-smoke only', () => {
    const f = 'src/a/b.android.tsx';
    expect(place([f], [I], env())).toEqual([f]);
    expect(place([f], [A], env())).toEqual([]);
  });

  it('prints a base file shadowed by a platform sibling', () => {
    const f = 'src/shared/health/create-health-repository.ts';
    const e = env({ exists: ['src/shared/health/create-health-repository.ios.ts'] });
    expect(place([f], [I], e)).toEqual([f]);
    expect(place([f], [A], e)).toEqual([]);
    expect(place([f], BOTH, e)).toEqual([]);
  });

  it('prints a platform-branching file when one platform is walked (os ===)', () => {
    const f = 'src/features/connect/components/connect-screen.tsx';
    const e = env({ files: { [f]: "<IntroRings source={os === 'ios' ? 'HEALTH' : 'HC'} />\n" } });
    expect(place([f], [A], e)).toEqual([f]);
    expect(place([f], BOTH, e)).toEqual([]);
  });

  it('prints an EXPO_OS file when one platform is walked', () => {
    const f = 'src/a.ts';
    const e = env({ files: { [f]: "if (process.env.EXPO_OS === 'ios') {}\n" } });
    expect(place([f], [I], e)).toEqual([f]);
    expect(place([f], BOTH, e)).toEqual([]);
  });

  it('prints Platform.select and Platform.OS files when one platform is walked', () => {
    const e = env({ files: { 'src/p.ts': 'Platform.select({})', 'src/q.ts': 'Platform.OS' } });
    expect(place(['src/p.ts', 'src/q.ts'], [A], e)).toEqual(['src/p.ts', 'src/q.ts']);
  });

  it('does not print a branching file for one token when both devices walk', () => {
    const e = env({ files: { 'src/q.ts': 'Platform.OS' } });
    expect(place(['src/q.ts'], [A], e, BOTH)).toEqual([]);
    expect(place(['src/q.ts'], [I], e, BOTH)).toEqual([]);
  });

  it('prints a .web. file', () => {
    expect(place(['src/a/b.web.tsx'], BOTH, env())).toEqual(['src/a/b.web.tsx']);
  });

  it('prints an unreadable src file (renamed or deleted)', () => {
    expect(place(['src/gone.ts'], BOTH, env())).toEqual(['src/gone.ts']);
  });

  it('prints the old path of a rename-only diff', () => {
    expect(place(['src/gone-old.ts', 'src/new.ts'], BOTH, env())).toEqual(['src/gone-old.ts']);
  });

  it.each([[['expo.plugins']], [['expo.android.permissions']], [['expo.ios.infoPlist.NSHealthShareUsageDescription']], [['expo.android.blockedPermissions']], [['expo.ios.entitlements.x']], [['expo.web.output']]])(
    'prints app.json when %p changed',
    (diff) => {
      expect(place(['app.json'], BOTH, env({ diff }))).toEqual(['app.json']);
    },
  );

  it('does not print app.json for a name change', () => {
    expect(place(['app.json'], BOTH, env({ diff: ['expo.name'] }))).toEqual([]);
  });

  it('prints app.json for an ios key on android-small', () => {
    expect(place(['app.json'], [A], env({ diff: ['expo.ios.bundleIdentifier'] }))).toEqual(['app.json']);
    expect(place(['app.json'], BOTH, env({ diff: ['expo.ios.bundleIdentifier'] }))).toEqual([]);
  });

  it('prints app.json for an android key on iphone-smoke', () => {
    expect(place(['app.json'], [I], env({ diff: ['expo.android.package'] }))).toEqual(['app.json']);
  });

  it('prints app.json with no base', () => {
    expect(place(['app.json'], BOTH, env({ diff: null }))).toEqual(['app.json']);
  });

  it('prints a path outside the device roots', () => {
    expect(place(['docs/a.md', 'scripts/x.sh', '.maestro/a.yaml'], BOTH, env())).toEqual(['docs/a.md', 'scripts/x.sh', '.maestro/a.yaml']);
  });

  it('does not print an asset or a root config', () => {
    expect(place(['assets/i.png', 'package.json', 'babel.config.js', 'tsconfig.json'], BOTH, env())).toEqual([]);
  });
});

describe('AC 2 appKeysDiff', () => {
  it('lists changed dotted keys', () => {
    const a = { expo: { name: 'a', plugins: ['x'], android: { permissions: ['p'] } } };
    const b = { expo: { name: 'b', plugins: ['x', 'y'], android: { permissions: ['p'] }, ios: { x: 1 } } };
    expect(appKeysDiff(a, b).sort()).toEqual(['expo.ios.x', 'expo.name', 'expo.plugins']);
  });
});

describe('AC 2 CLI', () => {
  let repo;
  let base;
  let head;
  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'renders-'));
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    fs.mkdirSync(path.join(repo, 'src'));
    fs.writeFileSync(path.join(repo, 'src/a.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(repo, 'app.json'), JSON.stringify({ expo: { name: 'a', plugins: [] } }));
    git('add', '.');
    git('commit', '-qm', 'base');
    base = git('rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'src/a.ts'), "export const a = Platform.OS === 'ios';\n");
    fs.writeFileSync(path.join(repo, 'app.json'), JSON.stringify({ expo: { name: 'a', plugins: ['p'] } }));
    git('commit', '-qam', 'head');
    head = git('rev-parse', 'HEAD');
  });
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }));

  const run = (args, input) => spawnSync('node', [CLI, ...args], { cwd: repo, input, encoding: 'utf8' });

  it('places files read at the sha', () => {
    const r = run([head, 'android-small', base], 'src/a.ts\napp.json\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('src/a.ts\napp.json\n');
  });

  it('reads the sha, not the working tree', () => {
    const r = run([base, 'android-small', base], 'src/a.ts\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });

  it('takes the walked set apart from the token asked about', () => {
    const r = run([head, 'android-small', base, 'android-small,iphone-smoke'], 'src/a.ts\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
  });

  it('exits 1 on empty input', () => {
    expect(run([head, 'android-small', base], '').status).toBe(1);
  });

  it('exits 1 on an unknown sha', () => {
    expect(run(['0000000', 'android-small', base], 'src/a.ts\n').status).toBe(1);
  });

  it('exits 1 on an unknown base', () => {
    expect(run([head, 'android-small', '0000000'], 'src/a.ts\n').status).toBe(1);
  });

  it('exits 1 on an unknown token', () => {
    expect(run([head, 'tablet', base], 'src/a.ts\n').status).toBe(1);
  });
});
