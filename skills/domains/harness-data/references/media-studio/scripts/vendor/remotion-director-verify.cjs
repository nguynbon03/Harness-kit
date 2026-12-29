#!/usr/bin/env node
/**
 * remotion-director-verify.cjs — Verifies Remotion rules availability & optional target project structure.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const arg = process.argv[2];
if (arg === '-h' || arg === '--help') {
  console.log('Usage: node remotion-director-verify.cjs [target-remotion-project-dir]');
  process.exit(0);
}

const remotionRulesDir = path.resolve(__dirname, '..', '..', '..', 'remotion', 'rules');
if (!fs.existsSync(remotionRulesDir)) {
  console.error(`FAIL: Remotion rules directory missing at ${remotionRulesDir}`);
  process.exit(1);
}
const rules = fs.readdirSync(remotionRulesDir).filter((f) => f.endsWith('.md'));
console.log(`PASS: Remotion craft rules available (${rules.length} files at ${remotionRulesDir})`);

if (arg) {
  const target = path.resolve(arg);
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    console.error(`FAIL: Target directory not found or not a directory: ${target}`);
    process.exit(1);
  }
  const pkgPath = path.join(target, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      const hasRemotion = Object.keys(allDeps).some((k) => k === 'remotion' || k.startsWith('@remotion/'));
      console.log(`${hasRemotion ? 'PASS' : 'WARN'}: package.json Remotion dependency check in ${target}`);
    } catch (err) {
      console.error(`FAIL: Invalid package.json in ${target}: ${err.message}`);
      process.exit(1);
    }
  }
}
process.exit(0);
