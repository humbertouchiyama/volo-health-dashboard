/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkFlow, checkPath, checkShotName } = require('../flow');

const CLI = path.join(__dirname, '..', 'flow.js');
const HEAD = 'appId: dev.practice.healthdashboard\n---\n';

const ALLOWED = `${HEAD}- stopApp
- launchApp
- openLink: healthdashboard://visual/today
- tapOn: { text: "Open", optional: true }
- extendedWaitUntil:
    visible: "Welcome back, Luke."
    timeout: 180000
# a comment
- tapOn: "Scores"
- scrollUntilVisible:
    element: "Sleep"
    direction: DOWN
- assertVisible: "LOWEST FIRST"
- assertNotVisible: "Welcome back, Luke."
- inputText: "hello"
- eraseText
- pressKey: Enter
- back
- hideKeyboard
- scroll
- swipe:
    direction: LEFT
- doubleTapOn: "x"
- longPressOn: "x"
- waitForAnimationToEnd
`;

describe('AC 5 checkFlow', () => {
  it('accepts a flow of allowed commands', () => {
    expect(checkFlow(ALLOWED)).toEqual([]);
  });

  it('accepts CRLF', () => {
    expect(checkFlow(ALLOWED.replace(/\n/g, '\r\n'))).toEqual([]);
  });

  it.each([
    ['runScript', `${HEAD}- runScript: x.js\n`],
    ['evalScript', `${HEAD}- evalScript: \${1}\n`],
    ['runFlow', `${HEAD}- runFlow: other.yaml\n`],
    ['clearState', `${HEAD}- clearState\n`],
    ['clearKeychain', `${HEAD}- clearKeychain\n`],
    ['clearState', `${HEAD}- launchApp:\n    clearState: true\n`],
    ['env', `${HEAD}- tapOn:\n    text: "x"\n    env:\n      A: 1\n`],
    ['onFlowStart', `${HEAD}- tapOn: "x"\nonFlowStart:\n  - tapOn: "y"\n`],
    ['onFlowComplete', `${HEAD}- tapOn: "x"\nonFlowComplete:\n  - tapOn: "y"\n`],
    ['takeScreenshot', `${HEAD}- takeScreenshot: a\n`],
  ])('refuses %s', (word, text) => {
    const r = checkFlow(text);
    expect(r).toContain(`${word} refused`);
  });

  it('refuses another appId', () => {
    expect(checkFlow('appId: com.other\n---\n- tapOn: "x"\n')).toContain('appId must be dev.practice.healthdashboard');
    expect(checkFlow(`${HEAD}- tapOn: "x"\n- launchApp:\n    appId: com.other\n`)).toContain('appId refused');
  });

  it('refuses an openLink outside the app scheme', () => {
    expect(checkFlow(`${HEAD}- openLink: https://x\n`)).toContain('openLink https://x refused');
    expect(checkFlow(`${HEAD}- openLink:\n    link: "https://x"\n`)).toContain('openLink https://x refused');
    expect(checkFlow(`${HEAD}- openLink: { link: "healthdashboard://visual/today" }\n`)).toEqual([]);
  });

  it('refuses an unknown command', () => {
    expect(checkFlow(`${HEAD}- copyTextFrom: "x"\n`)).toContain('command copyTextFrom refused');
  });

  it('refuses a missing ---', () => {
    expect(checkFlow('appId: dev.practice.healthdashboard\n- tapOn: "x"\n')).toContain('no --- after appId');
  });

  it('refuses a refused command indented under an allowed one', () => {
    expect(checkFlow(`${HEAD}- tapOn:\n    runScript: x.js\n`)).toContain('runScript refused');
  });

  it('refuses a JavaScript expression', () => {
    expect(checkFlow(`${HEAD}- inputText: "\${http.get('x')}"\n`)).toContain('expression ${} refused');
  });

  it('refuses a flow with no command', () => {
    expect(checkFlow(HEAD)).toContain('no command');
  });

  it.each([
    ['a scalar launchApp', '- launchApp: com.android.settings'],
    ['a scalar stopApp', '- stopApp: com.apple.mobilesafari'],
    ['a flow-map appId', '- launchApp: {"appId": com.android.settings}'],
    ['a quoted appId key', '- launchApp:\n    "appId": com.android.settings'],
    ['a quoted clearState key', '- launchApp:\n    "clearState": true'],
    ['an escaped expression', '- inputText: "$\\x7B1+1}"'],
    ['an expression across an escaped break', '- tapOn: "$\\\n  {1+1}"'],
    ['a NEL line break', '- tapOn: x\u0085- "runScript": a.js'],
    ['a second key on the item', '- tapOn: x\n  "runFlow": a.yaml'],
    ['a decoy link in a label', '- openLink: {link: https://evil.example, label: "link: healthdashboard://x"}'],
    ['a duplicate link', '- openLink:\n    link: healthdashboard://x\n    link: https://evil.example'],
    ['a quoted second link', '- openLink:\n    link: healthdashboard://x\n    "link": https://evil.example'],
    ['a decoy in a block scalar', '- openLink:\n    label: |\n      link: healthdashboard://x\n    "link": https://evil.example'],
    ['an openLink block with no link', '- openLink:\n    label: x\n- back'],
    ['an openLink browser key', '- openLink: { link: "healthdashboard://x", browser: true }'],
    ['an anchor', '- tapOn: &a x'],
    ['a second document', '- back\n---\n- back'],
    ['the Home key', '- pressKey: Home'],
  ])('refuses %s', (_, body) => {
    expect(checkFlow(`${HEAD}${body}\n`)).not.toEqual([]);
  });

  it('accepts nested maps, quoted regex text and a trailing comment', () => {
    const body = '- tapOn: { text: "Open", below: { text: "Open in .*" }, optional: true }\n- scrollUntilVisible: { element: { text: "Scores" } }\n- assertVisible: \'\\(1\\)\' # note\n- openLink:\n    link: healthdashboard://visual/today\n';
    expect(checkFlow(`${HEAD}${body}`)).toEqual([]);
  });
});

describe('AC 5 checkPath', () => {
  let run;
  beforeEach(() => {
    run = fs.mkdtempSync(path.join(os.tmpdir(), 'flowrun-'));
    fs.mkdirSync(path.join(run, 'walk', 'flows'), { recursive: true });
  });
  afterEach(() => fs.rmSync(run, { recursive: true, force: true }));

  it('accepts a flow in walk/flows with the right name', () => {
    const f = path.join(run, 'walk/flows/AC-1-android-small-1.yaml');
    fs.writeFileSync(f, ALLOWED);
    expect(checkPath(run, f)).toBeNull();
  });

  it('refuses a symlink out of walk/flows', () => {
    const out = path.join(run, 'ctl.yaml');
    fs.writeFileSync(out, ALLOWED);
    const f = path.join(run, 'walk/flows/AC-1-android-small-1.yaml');
    fs.symlinkSync(out, f);
    expect(checkPath(run, f)).toMatch(/not in walk\/flows/);
  });

  it('refuses a file in walk/', () => {
    const f = path.join(run, 'walk/AC-1-android-small-1.yaml');
    fs.writeFileSync(f, ALLOWED);
    expect(checkPath(run, f)).toMatch(/not in walk\/flows/);
  });

  it('refuses a bad name', () => {
    const f = path.join(run, 'walk/flows/probe.yaml');
    fs.writeFileSync(f, ALLOWED);
    expect(checkPath(run, f)).toMatch(/name/);
  });

  it('refuses a missing file', () => {
    expect(checkPath(run, path.join(run, 'walk/flows/AC-1-android-small-1.yaml'))).toMatch(/no file/);
  });

  it('CLI exits 2 with one flow: line per refusal and 0 when clean', () => {
    const f = path.join(run, 'walk/flows/AC-2-iphone-smoke-1.yaml');
    fs.writeFileSync(f, `${HEAD}- runScript: a.js\n- takeScreenshot: b\n`);
    const bad = spawnSync('node', [CLI, 'check', run, f], { encoding: 'utf8' });
    expect(bad.status).toBe(2);
    expect(bad.stdout.trim().split('\n')).toEqual(['flow: runScript refused', 'flow: takeScreenshot refused']);
    fs.writeFileSync(f, ALLOWED);
    expect(spawnSync('node', [CLI, 'check', run, f], { encoding: 'utf8' }).status).toBe(0);
  });
});

describe('AC 5 checkShotName', () => {
  it('accepts screen and case names only', () => {
    expect(checkShotName('../x')).toBe(false);
    expect(checkShotName('SCREEN-2')).toBe(true);
    expect(checkShotName('AC-3-iphone-smoke-2')).toBe(true);
    expect(checkShotName('AC-3-pixel-2')).toBe(false);
    expect(checkShotName('SCREEN-2/../../x')).toBe(false);
  });
});
