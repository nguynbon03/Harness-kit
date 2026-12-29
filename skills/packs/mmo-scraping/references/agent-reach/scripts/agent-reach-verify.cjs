#!/usr/bin/env node
/**
 * Deterministic Verification & CLI Runner for Skill: agent-reach
 * Origin Repo: Panniantong/Agent-Reach + Mendable/Firecrawl + Kepano/Defuddle
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const skillDir = path.resolve(__dirname, "..");
const skillMd = path.join(skillDir, "SKILL.md");
const refsDir = path.join(skillDir, "references");
const cliBin = path.join(process.env.HOME || "", ".local", "bin", "agent-reach");

const hasSkillMd = fs.existsSync(skillMd);
const refs = fs.existsSync(refsDir) ? fs.readdirSync(refsDir).filter(f => !f.startsWith(".")) : [];
const hasCli = fs.existsSync(cliBin);

const report = {
  skill: "agent-reach",
  originRepo: "Panniantong/Agent-Reach + Mendable/Firecrawl + Kepano/Defuddle",
  status: hasSkillMd ? "READY" : "MISSING_SKILL_MD",
  skillMdPath: skillMd,
  referencesCount: refs.length,
  references: refs,
  linkedCli: { name: "agent-reach", path: cliBin, installed: hasCli }
};

if (process.argv.includes("--exec-cli") && hasCli) {
  try {
    const out = execFileSync(cliBin, ["--help"], { encoding: "utf8", timeout: 5000 });
    report.cliHelpPreview = out.split("\n").slice(0, 15);
  } catch (e) {
    report.cliHelpPreview = [String(e.message || e).slice(0, 200)];
  }
}

console.log(JSON.stringify(report, null, 2));
process.exit(hasSkillMd ? 0 : 1);
