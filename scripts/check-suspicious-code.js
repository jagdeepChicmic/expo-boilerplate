#!/usr/bin/env node
/**
 * Guards against hidden/obfuscated code in config files (e.g. a payload pushed
 * far off-screen with whitespace in metro.config.js). Runs in CI + pre-commit.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const FILES = [
  'metro.config.js',
  'babel.config.js',
  'eslint.config.js',
  'app.config.ts',
  'index.ts',
  'App.tsx',
  'declarations.d.ts',
];
const MAX_LINE = 300;
const PATTERNS = [
  [/global\s*(\.|\[)/, 'assignment to global'],
  [/\beval\s*\(/, 'eval()'],
  [/new Function\s*\(/, 'new Function()'],
  [/String\.fromCharCode\s*\(\s*127/, 'obfuscation marker'],
  [/_\$_[0-9a-f]{4}/i, 'obfuscator identifier'],
  [/child_process/, 'child_process'],
];

let failed = false;
for (const file of FILES) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) continue;
  fs.readFileSync(full, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (line.length > MAX_LINE) {
        failed = true;
        console.error(`✖ ${file}:${i + 1} line is ${line.length} chars long`);
      }
      for (const [re, label] of PATTERNS) {
        if (re.test(line)) {
          failed = true;
          console.error(`✖ ${file}:${i + 1} suspicious: ${label}`);
        }
      }
    });
}

if (failed) {
  console.error(
    '\nSuspicious code found in config files. Review before merging.',
  );
  process.exit(1);
}
console.log('✔ No suspicious code found in config files.');
