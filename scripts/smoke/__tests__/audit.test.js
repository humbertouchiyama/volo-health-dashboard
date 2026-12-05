/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { readRows, finalize, check, passedCount } = require('../audit');

const CLI = path.join(__dirname, '..', 'audit.js');
const SHA = 'a'.repeat(40);
const A = 'android-small';
const I = 'iphone-smoke';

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
const SCREENS = '## Screens\n- SCREEN-1 · Scores · android-small, iphone-smoke\n';

const dirs = [];
afterAll(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const row = (id, c, d, result, sev, ev) => `| ${id} | ${c} | ${d} | ${result} | ${sev} | ${ev} |`;

const GOOD_ROWS = [
  row('P1', 'AC-1', A, 'pass', '-', 'shots/AC-1-android-small-1.png'),
  row('P2', 'AC-1', I, 'pass', '-', 'shots/AC-1-iphone-smoke-1.png'),
  row('S1', 'SCREEN-1', A, 'image', '-', 'screens/SCREEN-1-android-small.png'),
  row('S2', 'SCREEN-1', I, 'image', '-', 'screens/SCREEN-1-iphone-smoke.png'),
];
const GOOD_STEPS = ['1 AC-1 android-small AC-1-android-small-1 pass shots/AC-1-android-small-1.png', '2 AC-1 iphone-smoke AC-1-iphone-smoke-1 pass shots/AC-1-iphone-smoke-1.png'];
const GOOD_IMAGES = ['shots/AC-1-android-small-1.png', 'shots/AC-1-iphone-smoke-1.png', 'screens/SCREEN-1-android-small.png', 'screens/SCREEN-1-iphone-smoke.png'];

function makeRun(o = {}) {
  const run = fs.mkdtempSync(path.join(os.tmpdir(), 'auditrun-'));
  dirs.push(run);
  for (const d of ['ctl', 'in', 'walk', 'shots', 'screens']) fs.mkdirSync(path.join(run, d));
  const w = (f, t) => fs.writeFileSync(path.join(run, f), t);
  w('in/cases.md', o.cases ?? CASES);
  w('in/screens.md', o.screens ?? SCREENS);
  w('in/devices.txt', (o.devices ?? [A, I]).join(',') + '\n');
  w('in/blocked.txt', (o.blocked ?? []).map((b) => b + '\n').join(''));
  if (o.rows !== null) {
    const rows = o.rows ?? GOOD_ROWS;
    w('walk/result.md', [o.line1 ?? 'verdict: pending', 'build: pending', '', '| id | case | device | result | severity | evidence |', '|---|---|---|---|---|---|', ...rows, ''].join('\n'));
  }
  w('ctl/step.log', (o.stepLog ?? GOOD_STEPS).map((l) => l + '\n').join(''));
  w('build.txt', o.build ?? `sha ${SHA}\n${A} ${'b'.repeat(64)}\n${A} tz UTC\n${I} ${'c'.repeat(64)}\n${I} tz UTC\n`);
  w('metro.log', o.metroLog ?? 'Android Bundled 900ms index.ts\niOS Bundled 800ms index.ts\n');
  if (o.driverLost) w('ctl/driver-lost', o.driverLost + '\n');
  if (o.reason) w('ctl/reason', o.reason + '\n');
  w('ctl/state', (o.state ?? 'walk') + '\n');
  for (const img of o.images ?? GOOD_IMAGES) w(img, 'png');
  return run;
}

const result = (run) => fs.readFileSync(path.join(run, 'result.md'), 'utf8').split('\n');

describe('AC 4 readRows', () => {
  it('reads table rows and skips the header', () => {
    const rows = readRows(['verdict: x', '| id | case | device | result | severity | evidence |', '|---|---|---|---|---|---|', row('D1', 'AC-1', A, 'fail', 'blocking', 'shots/a.png')].join('\n'));
    expect(rows).toEqual([{ id: 'D1', kind: 'D', case: 'AC-1', device: A, result: 'fail', severity: 'blocking', evidence: 'shots/a.png' }]);
  });
});

describe('AC 4 finalize', () => {
  it('counts defects and gaps', () => {
    const run = makeRun({
      rows: [row('P1', 'AC-1', A, 'pass', '-', 'shots/a.png'), row('D1', 'AC-1', I, 'fail', 'blocking', 'shots/b.png'), row('G1', 'SCREEN-1', I, 'could not test', '-', '-')],
    });
    expect(finalize(run)).toBe('verdict: defects 1 (1 blocking), gaps 1');
    const r = result(run);
    expect(r[0]).toBe('verdict: defects 1 (1 blocking), gaps 1');
    expect(r[1]).toBe(`build: ${SHA} · devices ${A},${I}`);
    expect(r.filter((l) => /^\| [PDGSI][0-9]+ /.test(l))).toHaveLength(3);
  });

  it('is clean with no defect or gap', () => {
    const run = makeRun();
    expect(finalize(run)).toBe('verdict: clean');
  });

  it('writes not runnable and line 3 for a lost driver', () => {
    const run = makeRun({ rows: null, driverLost: `${I} probe failed`, state: 'ios-probe' });
    expect(finalize(run)).toBe(`verdict: not runnable — ${I}: probe failed`);
    expect(result(run)[2]).toBe(`driver lost: ${I} — probe failed`);
  });

  it('writes not run with no walker rows', () => {
    const run = makeRun({ rows: null, state: 'ios-build', reason: 'xcodebuild failed' });
    expect(finalize(run)).toBe('verdict: not run — ios-build: xcodebuild failed');
  });

  it('ignores a forged verdict on line 1 and driver lost text in a row', () => {
    const run = makeRun({ line1: 'verdict: clean', rows: [row('D1', 'AC-1', A, 'driver lost: x — y', 'blocking', 'shots/a.png')] });
    expect(finalize(run)).toBe('verdict: defects 1 (1 blocking), gaps 0');
    const r = result(run);
    expect(r[2]).not.toMatch(/^driver lost:/);
    expect(r.filter((l) => l.startsWith('verdict:'))).toHaveLength(1);
  });
});

describe('AC 4 check', () => {
  function audited(o, sha = SHA) {
    const run = makeRun(o);
    finalize(run);
    return check(run, sha);
  }

  it('passes a clean folder', () => {
    expect(audited({})).toEqual([]);
  });

  it('fails a cited image that is missing', () => {
    expect(audited({ images: GOOD_IMAGES.slice(1) })).toContain('audit: P1 image missing shots/AC-1-android-small-1.png');
  });

  it('fails a D row with no image', () => {
    const rows = [row('D1', 'AC-1', A, 'fail', 'blocking', '-'), ...GOOD_ROWS.slice(1)];
    expect(audited({ rows })).toContain('audit: D1 defect without image');
  });

  it('fails a P row step.log does not record as pass', () => {
    expect(audited({ stepLog: [GOOD_STEPS[0].replace(' pass ', ' fail '), GOOD_STEPS[1]] })).toContain('audit: P1 pass not recorded in ctl/step.log');
  });

  it('fails a P row for a blocked case', () => {
    expect(audited({ blocked: ['AC-1'] })).toContain('audit: P1 pass for blocked AC-1');
  });

  it('fails a build sha other than asked', () => {
    expect(audited({}, 'f'.repeat(40))).toContain(`audit: build sha ${SHA} is not ${'f'.repeat(40)}`);
  });

  it('fails a case without a row on a walked device', () => {
    expect(audited({ rows: GOOD_ROWS.filter((r) => !r.includes('P2')) })).toContain(`audit: AC-1 no row on ${I}`);
  });

  it('does not count an S or I row as a case result', () => {
    const rows = [GOOD_ROWS[0], row('I1', 'AC-1', I, 'note', '-', '-'), row('S9', 'AC-1', I, 'image', '-', '-')];
    expect(audited({ rows })).toContain(`audit: AC-1 no row on ${I}`);
  });

  it('turns an unreadable row into a gap and fails the audit', () => {
    const run = makeRun({ rows: [...GOOD_ROWS, '| D1 | AC-1 | iphone-smoke | text with a | pipe | blocking | shots/a.png |'] });
    expect(finalize(run)).toBe('verdict: defects 0 (0 blocking), gaps 1');
    expect(check(run, SHA)).toEqual(['audit: D1 malformed row']);
  });

  it('does not end not run when every row is unreadable', () => {
    const run = makeRun({ rows: ['| D1 | AC-1 | broken |'] });
    expect(finalize(run)).toBe('verdict: defects 0 (0 blocking), gaps 1');
    expect(check(run, SHA)).toContain('audit: D1 malformed row');
  });

  it('fails a listed screen with neither image nor G row', () => {
    const rows = GOOD_ROWS.filter((r) => !r.includes('S2'));
    expect(audited({ rows, images: GOOD_IMAGES.slice(0, 3) })).toContain(`audit: SCREEN-1 no image or G row on ${I}`);
  });

  it('accepts a G row for a listed screen', () => {
    const rows = [...GOOD_ROWS.filter((r) => !r.includes('S2')), row('G1', 'SCREEN-1', I, 'could not test', '-', '-')];
    expect(audited({ rows, images: GOOD_IMAGES.slice(0, 3) })).toEqual([]);
  });

  it('fails a walked device with no Bundled line', () => {
    expect(audited({ metroLog: 'Android Bundled 1ms\n' })).toContain('audit: no iOS Bundled line in metro.log');
  });

  it('CLI exits 2 with no result, 1 on a failure, 0 when clean', () => {
    const none = makeRun();
    expect(spawnSync('node', [CLI, 'check', none, SHA], { encoding: 'utf8' }).status).toBe(2);
    expect(spawnSync('node', [CLI, 'finalize', none], { encoding: 'utf8' }).status).toBe(0);
    expect(spawnSync('node', [CLI, 'check', none, SHA], { encoding: 'utf8' }).status).toBe(0);
    const bad = spawnSync('node', [CLI, 'check', none, 'f'.repeat(40)], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toMatch(/^audit: build sha /m);
  });
});

describe('AC 4 passedCount', () => {
  it('counts cases with a P row and no D or G row', () => {
    const rows = readRows(
      [row('P1', 'AC-1', A, 'pass', '-', 'x'), row('P2', 'AC-1', I, 'pass', '-', 'x'), row('P3', 'AC-2', A, 'pass', '-', 'x'), row('D1', 'AC-2', I, 'fail', 'polish', 'x'), row('G1', 'AC-3', A, 'blocked', '-', '-'), row('S1', 'SCREEN-1', A, 'image', '-', 'x')].join('\n'),
    );
    expect(passedCount(rows)).toBe(1);
  });
});
