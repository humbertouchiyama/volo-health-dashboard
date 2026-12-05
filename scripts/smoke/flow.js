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
// Commands whose keys are limited; any other key could change the target app or the URL handler.
const KEYS = { launchApp: ['label', 'optional', 'stopApp'], stopApp: ['label', 'optional'], openLink: ['link', 'label', 'optional'] };
const LEAVES_APP = /^(home|lock|power)$/i;
// Maestro's YAML 1.1 parser breaks lines on some of these where this check does not.
const CONTROL = /[\x00-\x08\x09\x0B\x0C\x0E-\x1F\x7F-\x9F\u2028\u2029\uFEFF]/;
const NAME = /^AC-[0-9]+-(android-small|iphone-smoke)-[0-9]+\.yaml$/;
const SHOT = /^(SCREEN-[0-9]+|AC-[0-9]+-(android-small|iphone-smoke)-[0-9]+)$/;

function skip(s, i) {
  while (s[i] === ' ') i++;
  return i;
}

// A strict subset of YAML: no escapes, anchors, tags, sequences, block scalars or quoted keys.
function scanValue(s, i, inMap) {
  const rest = s.slice(i);
  const quoted = rest.match(/^"([^"\\]*)"/) || rest.match(/^'((?:[^']|'')*)'/);
  if (quoted) return { text: quoted[1].replace(/''/g, "'"), end: i + quoted[0].length };
  if (s[i] === '{') return scanMap(s, i);
  if (/^(["'[\]{},&*!|>%@`#]|[?:-]( |$))/.test(rest)) return null;
  const plain = rest.match(inMap ? /^[^,{}[\]]*/ : /^.*?(?= #|$)/)[0];
  const text = plain.trim();
  if (text === '' || /: |:$| #/.test(text)) return null;
  return { text, end: i + plain.length };
}

function scanMap(s, i) {
  const pairs = [];
  i = skip(s, i + 1);
  while (s[i] !== '}') {
    const key = s.slice(i).match(/^([A-Za-z]+) *: +/);
    if (!key) return null;
    const value = scanValue(s, i + key[0].length, true);
    if (!value) return null;
    pairs.push([key[1], value]);
    i = skip(s, value.end);
    if (s[i] === ',') i = skip(s, i + 1);
    else if (s[i] !== '}') return null;
  }
  return { pairs, end: i + 1 };
}

// The whole of a line after a colon: one value and an optional comment.
function lineValue(s) {
  const value = scanValue(s, 0, false);
  return value && /^( *| +#.*)$/.test(s.slice(value.end)) ? value : null;
}

function checkKey(cmd, key, value, add) {
  if (REFUSED.includes(key)) return add(`${key} refused`);
  if (key === 'appId') return add('appId refused');
  if (KEYS[cmd] && !KEYS[cmd].includes(key)) add(`${cmd} ${key} refused`);
  if (value) checkValue(cmd, key, value, add);
}

function checkValue(cmd, key, value, add) {
  if (value.pairs) {
    if (key === 'link') add('openLink link refused');
    for (const [k, v] of value.pairs) checkKey(cmd, k, v, add);
    return;
  }
  if (key === 'link' && !value.text.startsWith('healthdashboard://')) add(`openLink ${value.text} refused`);
  if (cmd === 'pressKey' && LEAVES_APP.test(value.text)) add(`pressKey ${value.text} refused`);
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
  let block = null;
  let needsLink = false;
  const closeCommand = () => {
    if (needsLink) add('openLink with no link refused');
    needsLink = false;
    block = null;
  };
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    const bad = () => add(`line ${i + 1} refused`);
    if (CONTROL.test(line)) {
      add(`line ${i + 1}: control character refused`);
      continue;
    }
    if (/^ *(#.*)?$/.test(line)) continue;
    if (line.includes('${')) add('expression ${} refused');
    const child = line.match(/^ {3,}([A-Za-z]+) *:(?: +(.*))?$/);
    if (child) {
      if (!block) {
        if (REFUSED.includes(child[1])) add(`${child[1]} refused`);
        else bad();
        continue;
      }
      const rest = (child[2] || '').trim();
      const value = rest === '' || rest.startsWith('#') ? null : lineValue(rest);
      if (!value && rest !== '' && !rest.startsWith('#')) bad();
      checkKey(block, child[1], value, add);
      if (block === 'openLink' && child[1] === 'link') {
        if (value) needsLink = false;
        else bad();
      }
      continue;
    }
    closeCommand();
    const top = line.match(/^- ([A-Za-z]+) *(?:(:)(?: +(.*))?|(#.*))?$/);
    if (!top) {
      const word = line.match(/^([A-Za-z]+) *:/);
      if (word && REFUSED.includes(word[1])) add(`${word[1]} refused`);
      else bad();
      continue;
    }
    const cmd = top[1];
    commands++;
    if (!ALLOWED.has(cmd)) {
      add(REFUSED.includes(cmd) ? `${cmd} refused` : `command ${cmd} refused`);
      continue;
    }
    const rest = (top[3] || '').trim();
    if (rest === '' || rest.startsWith('#')) {
      if (top[2]) block = cmd;
      needsLink = cmd === 'openLink';
      continue;
    }
    const value = lineValue(rest);
    if (!value) {
      bad();
      for (const w of REFUSED) if (new RegExp(`\\b${w}\\b`).test(rest)) add(`${w} refused`);
      continue;
    }
    if (value.pairs) {
      checkValue(cmd, null, value, add);
      if (cmd === 'openLink' && !value.pairs.some(([k]) => k === 'link')) add('openLink with no link refused');
    } else if (cmd === 'openLink') {
      checkValue(cmd, 'link', value, add);
    } else if (cmd === 'launchApp' || cmd === 'stopApp') {
      add(`${cmd} ${value.text} refused`);
    } else {
      checkValue(cmd, null, value, add);
    }
  }
  closeCommand();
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
