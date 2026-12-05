/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseCases, tokensFor, parseScreens } = require('../cases');

const CLI = path.join(__dirname, '..', 'cases.js');

function caseText(id, fields = {}) {
  const f = {
    Checks: '- **Checks**: u1 AC 1',
    Device: null,
    'Entry point': '- **Entry point**: healthdashboard://visual/today',
    Preconditions: '- **Preconditions**: fake source, week of 3 Dec 2026',
    Steps: '- **Steps**:\n  1. Tap `Scores`',
    Expected: '- **Expected**:\n  1. `LOWEST FIRST` shows',
    ...fields,
  };
  const lines = [`### ${id} Scores — the list opens from Today`];
  for (const k of ['Checks', 'Device', 'Entry point', 'Preconditions', 'Steps', 'Expected']) {
    if (f[k]) lines.push(f[k]);
  }
  return lines.join('\n');
}

function file(...cases) {
  return ['## Smoke', ...cases, '<!-- /smoke -->', ''].join('\n');
}

describe('AC 1 parseCases', () => {
  it('accepts a full case', () => {
    const r = parseCases(file(caseText('AC-1')));
    expect(r.errors).toEqual([]);
    expect(r.cases).toHaveLength(1);
    expect(r.cases[0].id).toBe('AC-1');
    expect(r.cases[0].checks).toBe('u1 AC 1');
    expect(r.cases[0].device).toBeNull();
  });

  it.each([
    ['Expected', 'AC-1: no Expected'],
    ['Checks', 'AC-1: no Checks'],
    ['Entry point', 'AC-1: no Entry point'],
    ['Preconditions', 'AC-1: no Preconditions'],
    ['Steps', 'AC-1: no Steps'],
  ])('reports a missing %s', (field, msg) => {
    expect(parseCases(file(caseText('AC-1', { [field]: null }))).errors).toContain(msg);
  });

  it('reports unnumbered Steps', () => {
    const r = parseCases(file(caseText('AC-1', { Steps: '- **Steps**:\n  - Tap `Scores`' })));
    expect(r.errors).toContain('AC-1: no Steps');
  });

  it('reports unnumbered Expected', () => {
    const r = parseCases(file(caseText('AC-1', { Expected: '- **Expected**: it shows' })));
    expect(r.errors).toContain('AC-1: no Expected');
  });

  it('reports a device word outside Devices', () => {
    const r = parseCases(file(caseText('AC-1', { Device: '- **Device**: tablet' })));
    expect(r.errors).toContain('AC-1: unknown device tablet');
  });

  it('reports a file with no case', () => {
    expect(parseCases('## Smoke\nnothing\n').errors).toEqual(['no case']);
  });

  it('parses CRLF like LF', () => {
    const lf = file(caseText('AC-1', { Device: '- **Device**: Android' }), caseText('AC-2'));
    const a = parseCases(lf);
    const b = parseCases(lf.replace(/\n/g, '\r\n'));
    expect(b).toEqual(a);
    expect(b.errors).toEqual([]);
  });

  it('ends the last case at ## Screens when the marker is missing', () => {
    const text = ['## Smoke', caseText('AC-1'), '', '## Screens', '- SCREEN-1 · Scores · android-small', ''].join('\n');
    const r = parseCases(text);
    expect(r.errors).toEqual([]);
    expect(r.cases).toHaveLength(1);
    expect(r.cases[0].fields.Expected).not.toMatch(/SCREEN/);
  });

  it('stops at the closing marker', () => {
    const text = file(caseText('AC-1')) + '### AC-9 after the marker\n';
    expect(parseCases(text).cases.map((c) => c.id)).toEqual(['AC-1']);
  });
});

describe('AC 1 tokensFor', () => {
  it('maps the device words', () => {
    expect(tokensFor('Android')).toEqual(['android-small']);
    expect(tokensFor('iPhone')).toEqual(['iphone-smoke']);
    expect(tokensFor('iOS')).toEqual(['iphone-smoke']);
    expect(tokensFor('all')).toEqual(['android-small', 'iphone-smoke']);
    expect(tokensFor('phone')).toEqual(['android-small', 'iphone-smoke']);
    expect(tokensFor(null)).toEqual(['android-small', 'iphone-smoke']);
    expect(tokensFor('tablet')).toBeNull();
  });
});

describe('AC 1 parseScreens', () => {
  it('parses a screen row', () => {
    expect(parseScreens('## Screens\n- SCREEN-1 · Scores · android-small, iphone-smoke\n')).toEqual([
      { id: 'SCREEN-1', title: 'Scores', tokens: ['android-small', 'iphone-smoke'] },
    ]);
  });
});

describe('AC 1 CLI', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cases-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function run(args, text) {
    const f = path.join(dir, 'cases.md');
    fs.writeFileSync(f, text);
    return spawnSync('node', [CLI, ...args, f], { encoding: 'utf8' });
  }

  it('check exits 1 on a bad file', () => {
    const r = run(['check'], file(caseText('AC-1', { Expected: null })));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^cases: AC-1: no Expected$/m);
  });

  it('check exits 0 on a good file', () => {
    expect(run(['check'], file(caseText('AC-1'))).status).toBe(0);
  });

  it('devices prints both tokens for a case with no Device line', () => {
    const r = run(['devices'], file(caseText('AC-1')));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('AC-1 android-small,iphone-smoke\n');
  });

  it('screens prints the rows', () => {
    const r = run(['screens'], '## Screens\n- SCREEN-1 · Scores · android-small, iphone-smoke\n');
    expect(r.stdout).toBe('SCREEN-1 android-small,iphone-smoke Scores\n');
  });

  it.each(['- SCREEN-1 Scores android-small', '- SCREEN-1 · Scores · pixel'])('screens exits 1 on %s', (row) => {
    expect(run(['screens'], `## Screens\n${row}\n`).status).toBe(1);
  });
});
