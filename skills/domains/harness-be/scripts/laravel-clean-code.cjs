'use strict';

const fs = require('fs');
const path = require('path');

const REDUNDANT_REQUEST_CAST_RE =
  /\bis_numeric\s*\([^)]+\)\s*\?\s*\(int\)|\(\s*(?:int|string|float|bool)\s*\)\s*\$this->(?:validated|input)\s*\(/;
const CONTROLLER_VAR_USER_RE = /@var\s+\\?(?:App\\Models\\)?User\b/;
const CONTROLLER_PLUCK_UNIQUE_RE = /->pluck\s*\([^)]*\)[\s\S]{0,60}?->unique\s*\(/;
const UNASSIGNED_CARBON_STEP_RE =
  /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)->(?:add|sub)(?:Day|Days|Week|Weeks|Month|Months|Year|Years|Hour|Hours|Minute|Minutes)\s*\([^)]*\)\s*;/;

function findLineNumber(content, index) {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function lastRuleArrayStart(content, beforeIdx) {
  const slice = content.slice(0, beforeIdx);
  const re = /['"][A-Za-z0-9_.*]+['"]\s*=>\s*\[/g;
  let last = 0;
  let m;
  while ((m = re.exec(slice)) !== null) {
    last = m.index;
  }
  return last;
}

function scanEnumWithoutScalarRule(content, relPath, addViolation) {
  const enumRe = /Rule::enum\s*\(/g;
  let match;
  while ((match = enumRe.exec(content)) !== null) {
    const idx = match.index;
    const windowStart = lastRuleArrayStart(content, idx);
    const prefix = content.slice(windowStart, idx);
    if (!/['"](?:string|integer)['"]/.test(prefix)) {
      const lineNo = findLineNumber(content, idx);
      const snippet = (content.split('\n')[lineNo - 1] || '').trim();
      addViolation(
        'R6_ENUM_WITHOUT_SCALAR_RULE',
        'ERROR',
        relPath,
        lineNo,
        snippet,
        'Rule::enum() declared without a preceding \'string\' or \'integer\' validation rule.',
        'Add \'string\' or \'integer\' before Rule::enum(...) in rules() and avoid manual casts downstream.'
      );
    }
  }
}

function scanLaravelCleanCode({ files, rootDir, addViolation }) {
  const phpRelMap = [];
  let hasGroupedRequestSubfolder = false;

  for (const filePath of files) {
    if (!filePath.endsWith('.php')) continue;
    const relPath = path.relative(rootDir, filePath).replace(/\\/g, '/');
    phpRelMap.push({ filePath, relPath });
    if (/^app\/Http\/Requests\/[^/]+\/[^/]+\.php$/.test(relPath)) {
      hasGroupedRequestSubfolder = true;
    }
  }

  for (const { filePath, relPath } of phpRelMap) {
    if (
      hasGroupedRequestSubfolder &&
      /^app\/Http\/Requests\/[^/]+\.php$/.test(relPath)
    ) {
      addViolation(
        'R6_FLAT_FORM_REQUEST',
        'ERROR',
        relPath,
        1,
        relPath,
        `FormRequest "${relPath}" is placed flat in app/Http/Requests/ while module subfolders exist.`,
        'Move the FormRequest into its module folder (e.g. app/Http/Requests/<Module>/).'
      );
    }

    const isAppPhp = /^app\/.+\.php$/.test(relPath);
    const isFormRequest = /^app\/Http\/Requests\/.+\.php$/.test(relPath);
    const isController = /^app\/Http\/Controllers\/.+\.php$/.test(relPath);
    if (!isAppPhp) continue;

    let content;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const stepMatch = lines[i].match(UNASSIGNED_CARBON_STEP_RE);
      if (stepMatch) {
        addViolation(
          'R6_CARBON_IMMUTABLE_TRAP',
          'ERROR',
          relPath,
          i + 1,
          lines[i].trim(),
          `Unassigned date step on ${stepMatch[1]} risks an infinite loop when Eloquent casts to CarbonImmutable.`,
          `Assign the return value (${stepMatch[1]} = ${stepMatch[1]}->addDay()) so both Carbon and CarbonImmutable advance safely.`
        );
      }
    }

    if (isFormRequest) {
      for (let i = 0; i < lines.length; i++) {
        if (REDUNDANT_REQUEST_CAST_RE.test(lines[i])) {
          addViolation(
            'R6_REDUNDANT_REQUEST_CAST',
            'ERROR',
            relPath,
            i + 1,
            lines[i].trim(),
            'Redundant manual cast or is_numeric() check inside FormRequest.',
            'Declare explicit \'integer\'/\'string\' rules in rules() and use $this->integer()/$this->input() directly.'
          );
        }
      }
      scanEnumWithoutScalarRule(content, relPath, addViolation);
    }

    if (isController) {
      for (let i = 0; i < lines.length; i++) {
        if (CONTROLLER_VAR_USER_RE.test(lines[i])) {
          addViolation(
            'R6_CONTROLLER_INLINE_NOISE',
            'ERROR',
            relPath,
            i + 1,
            lines[i].trim(),
            'Redundant @var User docblock cast inside Controller.',
            'Enforce authentication in FormRequest::authorize() and use $request->user() cleanly.'
          );
        }
      }
      const pluckMatch = CONTROLLER_PLUCK_UNIQUE_RE.exec(content);
      if (pluckMatch) {
        const lineNo = findLineNumber(content, pluckMatch.index);
        addViolation(
          'R6_FAT_CONTROLLER_COLLECTION',
          'ERROR',
          relPath,
          lineNo,
          (lines[lineNo - 1] || '').trim(),
          'Inline ->pluck()->unique() aggregation inside Controller.',
          'Keep Controllers thin: move query scopes and collection summaries onto the Eloquent Model.'
        );
      }
    }
  }
}

module.exports = { scanLaravelCleanCode };
