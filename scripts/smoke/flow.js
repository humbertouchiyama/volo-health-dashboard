#!/usr/bin/env node
// Checks a walker-written Maestro flow before it runs. Usage: flow.js check <run> <file>. Spec: Design, "Flows are checked".
const fs = require('fs');
const path = require('path');

const APP = 'dev.practice.healthdashboard';
const ALLOWED = new Set([
  'launchApp',
  'stopApp',
  'openLink',
  'tapOn',
  'doubleTapOn',
  'longPressOn',
  'inputText',
  'eraseText',
  'pressKey',
  'back',
  'hideKeyboard',
  'scroll',
  'scrollUntilVisible',
  'swipe',
  'assertVisible',
  'assertNotVisible',
  'extendedWaitUntil',
  'waitForAnimationToEnd',
]);
const REFUSED = ['runScript', 'evalScript', 'runFlow', 'clearState', 'clearKeychain', 'env', 'onFlowStart', 'onFlowComplete', 'takeScreenshot'];
const NAME = /^AC-[0-9]+-(android-small|iphone-smoke)-[0-9]+\.yaml$/;
const SHOT = /^(SCREEN-[0-9]+|AC-[0-9]+-(android-small|iphone-smoke)-[0-9]+)$/;

function unquote(v) {
  return v.trim().replace(/^["']|["']$/g, '');
}

function keyIn(line, word) {
  return new RegExp(`(^|[\\s{,-])${word}\\s*:`).test(line) || new RegExp(`^\\s*-\\s*${word}\\s*$`).test(line);
}

function checkFlow(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const reasons = [];
  const add = (r) => {
    if (!reasons.includes(r)) reasons.push(r);
  };
  if (lines[0] !== `appId: ${APP}`) add(`appId must be ${APP}`);
  if (lines[1] !== '---') add('no --- after appId');
  let commands = 0;
  let openLinkPending = false;
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '' || /^\s*#/.test(line)) continue;
    if (line.includes('${')) add('expression ${} refused');
    for (const w of REFUSED) if (keyIn(line, w)) add(`${w} refused`);
    if (keyIn(line, 'appId')) add('appId refused');
    if (openLinkPending && /^\s+link\s*:/.test(line)) {
      const v = unquote(line.replace(/^\s+link\s*:/, ''));
      if (!v.startsWith('healthdashboard://')) add(`openLink ${v} refused`);
      openLinkPending = false;
      continue;
    }
    if (/^\S/.test(line)) {
      openLinkPending = false;
      const m = line.match(/^- ([A-Za-z]+)\s*(:(.*))?$/);
      if (!m) {
        const top = line.match(/^([A-Za-z]+)\s*:/);
        if (!top || !REFUSED.includes(top[1])) add(`line ${i + 1} refused`);
        continue;
      }
      const cmd = m[1];
      commands++;
      if (!ALLOWED.has(cmd)) {
        if (!REFUSED.includes(cmd)) add(`command ${cmd} refused`);
        continue;
      }
      if (cmd === 'openLink') {
        const rest = (m[3] || '').trim();
        if (rest === '') {
          openLinkPending = true;
        } else {
          const inline = rest.match(/^\{.*\blink\s*:\s*([^,}]+)/);
          const v = unquote(inline ? inline[1] : rest);
          if (!v.startsWith('healthdashboard://')) add(`openLink ${v} refused`);
        }
      }
    }
  }
  if (openLinkPending) add('openLink with no link refused');
  if (commands === 0) add('no command');
  return reasons;
}

function checkPath(run, file) {
  let real;
  let flows;
  try {
    real = fs.realpathSync(file);
  } catch {
    return `no file ${file}`;
  }
  try {
    flows = fs.realpathSync(path.join(run, 'walk', 'flows'));
  } catch {
    return 'no walk/flows in the run';
  }
  if (path.dirname(real) !== flows) return `${file} not in walk/flows`;
  if (!NAME.test(path.basename(real))) return `name ${path.basename(real)} is not AC-<n>-<token>-<k>.yaml`;
  if (!fs.statSync(real).isFile()) return `${file} is not a file`;
  return null;
}

function checkShotName(name) {
  return SHOT.test(String(name));
}

function main(argv) {
  const [cmd, run, file] = argv;
  if (cmd !== 'check' || !run || !file) {
    process.stdout.write('flow: usage: flow.js check <run> <file>\n');
    return 2;
  }
  const p = checkPath(run, file);
  if (p) {
    process.stdout.write(`flow: ${p}\n`);
    return 2;
  }
  const reasons = checkFlow(fs.readFileSync(fs.realpathSync(file), 'utf8'));
  for (const r of reasons) process.stdout.write(`flow: ${r}\n`);
  return reasons.length ? 2 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { checkFlow, checkPath, checkShotName };
