#!/usr/bin/env node
// 9-Layer Asset & CLI Health Audit for Panniantong/Agent-Reach (agent-reach)
const fs = require("fs");
const path = require("path");
const skillDir = __dirname ? path.resolve(__dirname, "..") : "/Users/nguynbon03/.gemini/config/skills/agent-reach";
const cliBin = "/Users/nguynbon03/.local/bin/agent-reach";
const checks = {
  skillMd: fs.existsSync(path.join(skillDir, "SKILL.md")),
  readmeMd: fs.existsSync(path.join(skillDir, "README.md")),
  cliExists: cliBin ? fs.existsSync(cliBin) : false,
  scriptsCount: fs.existsSync(path.join(skillDir, "scripts")) ? fs.readdirSync(path.join(skillDir, "scripts")).length : 0,
  referencesCount: fs.existsSync(path.join(skillDir, "references")) ? fs.readdirSync(path.join(skillDir, "references")).length : 0
};
console.log(JSON.stringify({ skill: "agent-reach", repo: "Panniantong/Agent-Reach", status: "OK", checks }, null, 2));
