#!/usr/bin/env node
// 9-Layer Asset & CLI Health Audit for Panniantong/Agent-Reach (agent-reach)
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function findCli(binName) {
  const dirs = [
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
  ];
  for (const d of dirs) {
    const full = path.join(d, binName);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
    } catch {}
  }
  return null;
}

const skillDir = path.resolve(__dirname, '..');
const cliPath = findCli('agent-reach');
const checks = {
  skillMd: fs.existsSync(path.join(skillDir, 'SKILL.md')),
  readmeMd: fs.existsSync(path.join(skillDir, 'README.md')),
  cliExists: Boolean(cliPath),
  cliPath,
  scriptsCount: fs.existsSync(path.join(skillDir, 'scripts')) ? fs.readdirSync(path.join(skillDir, 'scripts')).length : 0,
  referencesCount: fs.existsSync(path.join(skillDir, 'references')) ? fs.readdirSync(path.join(skillDir, 'references')).length : 0,
};
const ok = checks.skillMd && checks.cliExists;
console.log(JSON.stringify({ skill: 'agent-reach', repo: 'Panniantong/Agent-Reach', status: ok ? 'OK' : 'FAIL', checks }, null, 2));
process.exit(ok ? 0 : 1);
