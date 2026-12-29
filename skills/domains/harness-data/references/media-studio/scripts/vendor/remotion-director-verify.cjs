#!/usr/bin/env node
/**
 * remotion-director-verify.cjs — Delegates directly to the real Remotion composition verifier.
 */
'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const realScript = path.resolve(__dirname, '..', '..', '..', 'remotion-video-director', 'scripts', 'remotion-director-verify.cjs');
const r = spawnSync(process.execPath, [realScript, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
