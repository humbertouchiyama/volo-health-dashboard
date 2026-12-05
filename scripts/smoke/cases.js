#!/usr/bin/env node
// Smoke case file check. Usage: cases.js check|devices|screens <file>. Spec: docs/adw/specs/2026-12-04-app-smoke.md.
const fs = require('fs');

const BOTH = ['android-small', 'iphone-smoke'];
const WORDS = {
  android: ['android-small'],
  ios: ['iphone-smoke'],
  iphone: ['iphone-smoke'],
  phone: BOTH,
  all: BOTH,
  'android-small': ['android-small'],
  'iphone-smoke': ['iphone-smoke'],
};
const REQUIRED = ['Checks', 'Entry point', 'Preconditions', 'Steps', 'Expected'];
const NUMBERED = new Set(['Steps', 'Expected']);

function tokensFor(word) {
  if (word === null || word === undefined) return [...BOTH];
  const t = WORDS[String(word).trim().toLowerCase()];
  return t ? [...t] : null;
}

// A Device line may name several words: "Android, iOS".
function deviceTokens(line) {
  if (line === null) return { tokens: [...BOTH], bad: [] };
  const words = line.split(/[,/]|\s+and\s+/).map((w) => w.replace(/`/g, '').trim()).filter(Boolean);
  const set = new Set();
  const bad = [];
  for (const w of words) {
    const t = tokensFor(w);
    if (t) t.forEach((x) => set.add(x));
    else bad.push(w);
  }
  if (words.length === 0) bad.push('(empty)');
  return { tokens: BOTH.filter((x) => set.has(x)), bad };
}

function splitLines(text) {
  return String(text).replace(/\r\n?/g, '\n').split('\n');
}

function parseCases(text) {
  const cases = [];
  const errors = [];
  let cur = null;
  let field = null;
  const close = () => {
    if (cur) cases.push(cur);
    cur = null;
    field = null;
  };
  for (const line of splitLines(text)) {
    if (/^<!-- \/smoke -->/.test(line)) {
      close();
      break;
    }
    const head = line.match(/^### (AC-[0-9]+)\b(.*)$/);
    if (head) {
      close();
      cur = { id: head[1], title: head[2].replace(/^\s*/, ''), device: null, checks: null, fields: {} };
      continue;
    }
    if (/^###? /.test(line) || /^## /.test(line)) {
      close();
      continue;
    }
    if (!cur) continue;
    const f = line.match(/^- \*\*([A-Za-z ]+)\*\*:\s*(.*)$/);
    if (f) {
      field = f[1];
      cur.fields[field] = f[2];
      if (field === 'Device') cur.device = f[2].trim();
      if (field === 'Checks') cur.checks = f[2].trim();
      continue;
    }
    if (field && line.trim() !== '') cur.fields[field] += '\n' + line;
  }
  close();
  if (cases.length === 0) return { cases, errors: ['no case'] };
  for (const c of cases) {
    for (const k of REQUIRED) {
      const v = c.fields[k];
      const ok = v !== undefined && (NUMBERED.has(k) ? /^\s*[0-9]+\.\s+\S/m.test(v.split('\n').slice(1).join('\n')) : v.trim() !== '');
      if (!ok) errors.push(`${c.id}: no ${k}`);
    }
    const d = deviceTokens(c.device);
    for (const w of d.bad) errors.push(`${c.id}: unknown device ${w}`);
    c.tokens = d.tokens;
  }
  return { cases, errors };
}

function parseScreens(text) {
  const out = [];
  for (const line of splitLines(text)) {
    const m = line.match(/^- (SCREEN-[0-9]+) · (.+) · ([^·]+)$/);
    if (!m) continue;
    out.push({ id: m[1], title: m[2].trim(), tokens: m[3].split(',').map((t) => t.trim()).filter(Boolean) });
  }
  return out;
}

// A screen row the audit would skip or never require.
function screenErrors(text) {
  const errors = [];
  for (const line of splitLines(text)) {
    if (!/^- SCREEN-/.test(line)) continue;
    const s = parseScreens(line)[0];
    if (!s || s.tokens.length === 0) errors.push(`bad screen row ${line}`);
    else for (const t of s.tokens.filter((x) => !BOTH.includes(x))) errors.push(`${s.id}: unknown device ${t}`);
  }
  return errors;
}

function main(argv) {
  const [cmd, file] = argv;
  if (!['check', 'devices', 'screens'].includes(cmd) || !file) {
    process.stdout.write('cases: usage: cases.js check|devices|screens <file>\n');
    return 1;
  }
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    process.stdout.write(`cases: cannot read ${file}\n`);
    return 1;
  }
  if (cmd === 'screens') {
    const errors = screenErrors(text);
    if (errors.length) {
      for (const e of errors) process.stdout.write(`cases: ${e}\n`);
      return 1;
    }
    for (const s of parseScreens(text)) process.stdout.write(`${s.id} ${s.tokens.join(',')} ${s.title}\n`);
    return 0;
  }
  const r = parseCases(text);
  if (r.errors.length) {
    for (const e of r.errors) process.stdout.write(`cases: ${e}\n`);
    return 1;
  }
  if (cmd === 'devices') for (const c of r.cases) process.stdout.write(`${c.id} ${c.tokens.join(',')}\n`);
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { parseCases, tokensFor, parseScreens, deviceTokens };
