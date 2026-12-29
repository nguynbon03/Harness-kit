#!/usr/bin/env node
/**
 * clean-arch-gate — Sub-30ms Clean Architecture (3-Gear Hex-DDD) & Kent Beck Simple Design Gate
 * Enforces:
 *   Rule 1: Dependency Rule & Domain Purity (domain/entities importing infra/adapters/UI/ORM/HTTP or *Impl)
 *   Rule 2: Composition Root Law (inner layers importing AppContainer / Container.get / Module.provide)
 *   Rule 3: Fake/Mock Adapter Leakage (Fake* or Mock* referenced outside data/infra/adapters/di/test)
 *   Rule 4: Modular Monolith Cross-Module Boundary (modules/A importing modules/B/internal or infrastructure)
 *   Rule 5: Kent Beck Smells & Hygiene (>500 LOC files, >5 primitive params, TODO: implement / ... rest of code)
 */

const fs = require('fs');
const path = require('path');

const startNs = process.hrtime.bigint();

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: clean-arch-gate [target-dir] [--json] [--strict]

Rules Checked:
  R1_DOMAIN_PURITY        Inner domain/entities importing outer infra/adapters/UI/ORM/HTTP or *Impl
  R2_COMPOSITION_ROOT     Inner layers calling DI containers (AppContainer, Container.get, Module.provide)
  R3_FAKE_LEAKAGE         Fake* or Mock* referenced outside data/infra/adapters/di/test
  R4_CROSS_MODULE         Direct cross-module internal/infrastructure imports (modules/A -> modules/B/internal)
  R5_BECK_SMELLS          Files >500 LOC, functions with >5 primitive params, or lazy TODO placeholders`);
  process.exit(0);
}

const jsonMode = args.includes('--json');
const strictMode = args.includes('--strict');
const targetArg = args.find((a) => !a.startsWith('-')) || '.';
const rootDir = path.resolve(process.cwd(), targetArg);

const IGNORE_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
  '.svelte-kit', '.venv', 'venv', '__pycache__', '.turbo', 'vendor', 'target',
  '.idea', '.vscode', '.cache', 'tmp', 'temp', 'plans', 'docs', '.serena', '.graphify'
]);

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.kt', '.cs', '.php', '.rb', '.dart', '.swift'
]);

const MAX_FILES = 2500;
const files = [];

function walk(dir) {
  if (files.length >= MAX_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.name.startsWith('.') && entry.name !== '.') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) walk(fullPath);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (CODE_EXTS.has(ext) && !entry.name.endsWith('.min.js') && !entry.name.endsWith('.d.ts')) {
        files.push(fullPath);
        if (files.length >= MAX_FILES) return;
      }
    }
  }
}

if (fs.existsSync(rootDir)) {
  const stat = fs.statSync(rootDir);
  if (stat.isFile()) files.push(rootDir);
  else walk(rootDir);
}

// Pre-compiled regexes for <30ms multi-language scanning (JS/TS, PHP, Python, Java/Kotlin, C#, Rust, Go)
const JS_IMPORT_RE = /(?:import\s+.*?\s+from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\))/;
const PHP_USE_RE = /^\s*use\s+([A-Za-z0-9_]+(?:\\[A-Za-z0-9_]+)+)(?:\s+as\s+[A-Za-z0-9_]+)?\s*;/;
const PY_IMPORT_RE = /^\s*(?:from\s+([a-zA-Z0-9_.]+)\s+import\s+|import\s+([a-zA-Z0-9_.]+))/;
const JVM_DOTNET_RUST_IMPORT_RE = /^\s*(?:import|using|use)\s+([A-Za-z0-9_]+(?:(?:\.|::)[A-Za-z0-9_*]+)+)\s*;?/;

function extractImportTarget(line) {
  let m = line.match(JS_IMPORT_RE);
  if (m) return m[1] || m[2] || '';
  m = line.match(PHP_USE_RE);
  if (m) return m[1].replace(/\\/g, '/');
  m = line.match(PY_IMPORT_RE);
  if (m) return (m[1] || m[2] || '').replace(/\./g, '/');
  m = line.match(JVM_DOTNET_RUST_IMPORT_RE);
  if (m) return m[1].replace(/::|\./g, '/');
  return '';
}

const OUTER_LAYER_IMPORT_RE = /(?:^|\/|@)(?:infrastructure|infra|persistence|adapters|controllers|interfaces\/http|http\/controllers|httpkernel|eloquent|illuminate\/http|illuminate\/database\/eloquent|presentation|ui|views|pages|components|orm|prisma|typeorm|mongoose|sequelize|drizzle-orm|express|fastify|nestjs|axios|react|vue|next|sqlalchemy|fastapi|django|gorm|gin)(?:\/|$|-)/i;
const DOMAIN_FORBIDDEN_APP_RE = /(?:^|\/)(?:application|usecases|use-cases)(?:\/|$)/i;
const IMPL_REF_RE = /\b([A-Z][A-Za-z0-9_]*Impl)\b/;
const DI_CONTAINER_RE = /\b(AppContainer|Container\.get|Module\.provide|ServiceLocator\.get|getContainer\(|injectContainer)\b/;
const FAKE_MOCK_RE = /\b((?:Fake|Mock)[A-Z][A-Za-z0-9_]+)\b/;
const MODULE_PATH_RE = /(?:^|\/)(?:modules|features)\/([^/]+)\//;
const CROSS_MODULE_IMPORT_RE = /(?:^|\/)(?:modules|features)\/([^/'"]+)\/(internal|infrastructure|infra|data|adapters|repositories|persistence)(?:\/|$)/;
const PRIMITIVE_PARAMS_RE = /(?:function\s+[A-Za-z0-9_]*|constructor|[A-Za-z0-9_]+\s*\??\s*)\(\s*([^)]{45,})\)/;
const PRIMITIVE_TYPE_TOKEN_RE = /:\s*(?:string|number|boolean|int|float|bool|str|any)\b/gi;
const LAZY_TODO_RE = /(?:\bTODO:\s*implement\b|\/\/\s*\.\.\.\s*rest of (?:code|implementation)|#\s*\.\.\.\s*rest of (?:code|implementation))/i;

const violations = [];

function addViolation(rule, severity, relFile, line, snippet, message, remediation) {
  violations.push({
    rule,
    severity,
    file: relFile,
    line,
    location: `${relFile}:${line}`,
    snippet: snippet.trim().slice(0, 110),
    message,
    remediation
  });
}

for (let f = 0; f < files.length; f++) {
  const filePath = files[f];
  if (path.resolve(filePath) === path.resolve(__filename)) continue;
  const relPath = path.relative(rootDir, filePath).replace(/\\/g, '/') || path.basename(filePath);
  const normPath = '/' + relPath.toLowerCase();

  const isTestFile =
    normPath.includes('/test/') ||
    normPath.includes('/tests/') ||
    normPath.includes('/__tests__/') ||
    normPath.includes('/__mocks__/') ||
    normPath.includes('/mocks/') ||
    normPath.includes('/fixtures/') ||
    /\.(test|spec|e2e)\.[a-z0-9]+$/i.test(normPath);

  const isDomainLayer =
    !isTestFile && (normPath.includes('/domain/') || normPath.includes('/entities/'));

  const isApplicationLayer =
    !isTestFile &&
    !isDomainLayer &&
    (normPath.includes('/application/') || normPath.includes('/usecases/') || normPath.includes('/use-cases/'));

  const isInnerLayer =
    !isTestFile &&
    (isDomainLayer ||
      isApplicationLayer ||
      normPath.includes('/presentation/') ||
      normPath.includes('/ui/'));

  const isCompositionOrAllowedFakeDir =
    isTestFile ||
    normPath.includes('/data/') ||
    normPath.includes('/infra/') ||
    normPath.includes('/infrastructure/') ||
    normPath.includes('/adapters/') ||
    normPath.includes('/di/') ||
    normPath.includes('/composition/') ||
    normPath.includes('/config/') ||
    /(?:container|module|bootstrap|main|index)\.[a-z0-9]+$/i.test(normPath);

  const modMatch = relPath.match(MODULE_PATH_RE);
  const currentModule = modMatch ? modMatch[1] : null;

  let content;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    continue;
  }

  const lines = content.split('\n');

  // Rule 5a: Large File (>500 LOC WARN/FAIL) + Soft 400-LOC Headroom Advisory (non-blocking INFO)
  if (!isTestFile && lines.length > 500) {
    addViolation(
      'R5_BECK_SMELLS',
      'WARN',
      relPath,
      lines.length,
      `File length: ${lines.length} LOC (>500 ceiling)`,
      `Large file (${lines.length} LOC) violates Kent Beck Simple Design & <500 LOC modularity ceiling.`,
      `Split along seams with >=2 adapters or distinct domain concepts. Do not extract single-use pass-through files; apply the deletion test first.`
    );
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    const isComment =
      trimmed.startsWith('//') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('/*') ||
      (trimmed.startsWith('#') && !trimmed.startsWith('#!'));

    // Rule 5c: Lazy placeholder check (even in comments)
    if (LAZY_TODO_RE.test(line)) {
      addViolation(
        'R5_BECK_SMELLS',
        'ERROR',
        relPath,
        i + 1,
        trimmed,
        'Unimplemented placeholder ("TODO: implement" or "... rest of code") left in source.',
        'Replace placeholder with complete production logic or an explicit tracked Port/Fake adapter.'
      );
    }

    if (isComment) continue;

    // Rule 1: Dependency Rule & Domain / Application Purity
    if (isDomainLayer) {
      const impTarget = extractImportTarget(line);
      if (impTarget && (OUTER_LAYER_IMPORT_RE.test(impTarget) || DOMAIN_FORBIDDEN_APP_RE.test(impTarget))) {
        addViolation(
          'R1_DOMAIN_PURITY',
          'ERROR',
          relPath,
          i + 1,
          trimmed,
          `Domain/Entity layer imports outer layer or framework "${impTarget}".`,
          'Invert the dependency: define a consumer-owned Port (interface) in domain/application and implement the adapter in infrastructure/.'
        );
      }
      const implMatch = line.match(IMPL_REF_RE);
      if (implMatch) {
        addViolation(
          'R1_DOMAIN_PURITY',
          'ERROR',
          relPath,
          i + 1,
          trimmed,
          `Domain layer references concrete implementation "${implMatch[1]}".`,
          'Depend only on the abstract Port/Repository interface inside domain and use cases.'
        );
      }
    } else if (isApplicationLayer) {
      const impTarget = extractImportTarget(line);
      if (impTarget && OUTER_LAYER_IMPORT_RE.test(impTarget)) {
        addViolation(
          'R1_APPLICATION_BOUNDARY',
          'ERROR',
          relPath,
          i + 1,
          trimmed,
          `Application/UseCase layer imports outer Infrastructure/ORM/HTTP "${impTarget}".`,
          'Define a Port/Repository interface in Domain and bind the Eloquent/Infrastructure adapter in ServiceProvider or Composition Root.'
        );
      }
      const implMatch = line.match(IMPL_REF_RE);
      if (implMatch) {
        addViolation(
          'R1_APPLICATION_BOUNDARY',
          'ERROR',
          relPath,
          i + 1,
          trimmed,
          `Application/UseCase layer references concrete implementation "${implMatch[1]}".`,
          'Depend only on the abstract Port/Repository interface inside Application UseCases.'
        );
      }
    }

    // Rule 2: Composition Root Law
    if (isInnerLayer && !isCompositionOrAllowedFakeDir && DI_CONTAINER_RE.test(line)) {
      addViolation(
        'R2_COMPOSITION_ROOT',
        'ERROR',
        relPath,
        i + 1,
        trimmed,
        'Inner layer directly references DI Container / Service Locator.',
        'Pass dependencies via constructor/function parameters and wire concrete adapters exclusively in the Composition Root (di/ or main).'
      );
    }

    // Rule 3: Fake/Mock Adapter Leakage
    if (!isCompositionOrAllowedFakeDir) {
      const fakeMatch = line.match(FAKE_MOCK_RE);
      if (fakeMatch && !/FakeTimers|MockDate/.test(fakeMatch[1])) {
        addViolation(
          'R3_FAKE_LEAKAGE',
          'ERROR',
          relPath,
          i + 1,
          trimmed,
          `Test double "${fakeMatch[1]}" leaked into production layer outside data/infra/adapters/di/test.`,
          'Inject the Port interface into domain/usecases/UI and bind Fake* -> Live* only inside the Composition Root or test suite.'
        );
      }
    }

    // Rule 4: Modular Monolith Cross-Module Boundary
    if (currentModule && !isTestFile) {
      const rawImp = extractImportTarget(line) || line;
      const resolvedImp = rawImp.startsWith('.')
        ? path.posix.normalize(path.posix.join(path.posix.dirname(relPath), rawImp))
        : rawImp;
      const crossMatch = resolvedImp.match(CROSS_MODULE_IMPORT_RE) || line.match(CROSS_MODULE_IMPORT_RE);
      if (crossMatch && crossMatch[1] !== currentModule) {
        addViolation(
          'R4_CROSS_MODULE',
          'ERROR',
          relPath,
          i + 1,
          trimmed,
          `Module "${currentModule}" directly imports internal "${crossMatch[2]}" of module "${crossMatch[1]}".`,
          `Import only from module "${crossMatch[1]}" public entry contract (modules/${crossMatch[1]}/index or contracts) or communicate via domain events.`
        );
      }
    }

    // Rule 5b: Kent Beck Primitive Obsession (>5 primitive parameters in a signature)
    if (!isTestFile && line.includes('(') && line.includes(':')) {
      const paramMatch = line.match(PRIMITIVE_PARAMS_RE);
      if (paramMatch) {
        const primitiveMatches = paramMatch[1].match(PRIMITIVE_TYPE_TOKEN_RE);
        if (primitiveMatches && primitiveMatches.length > 5) {
          addViolation(
            'R5_BECK_SMELLS',
            'WARN',
            relPath,
            i + 1,
            trimmed,
            `Signature has ${primitiveMatches.length} primitive parameters (>5 threshold — Primitive Obsession / Long Parameter List).`,
            'Introduce a Parameter Object or Kent Beck Self-Validating Value Object (e.g. Money, DateRange, EmailAddress).'
          );
        }
      }
    }
  }
}

const { scanDeepModuleAdvisories } = require('./deep-module-hints.cjs');
const { scanLaravelCleanCode } = require('./laravel-clean-code.cjs');
scanLaravelCleanCode({ files, rootDir, addViolation });
const deepHints = scanDeepModuleAdvisories({ files, rootDir });
for (const filePath of files) {
  const relPath = path.relative(rootDir, filePath).replace(/\\/g, '/');
  if (/(^|\/)(__tests__|tests|test)\/|\.test\.|\.spec\./i.test(relPath)) continue;
  try {
    const loc = fs.readFileSync(filePath, 'utf8').split('\n').length;
    if (loc > 400 && loc <= 500) {
      deepHints.advisories.push({
        rule: 'R5_HEADROOM_400',
        location: `${relPath}:${loc}`,
        message: `Approaching 500-LOC ceiling (${loc}/500 LOC).`,
        remediation: 'Plan a cohesive split along domain seams before adding features.',
      });
    }
  } catch { /* ignore */ }
}
const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
const errorCount = violations.filter((v) => v.severity === 'ERROR').length;
const warnCount = violations.filter((v) => v.severity === 'WARN').length;
const passed = strictMode ? violations.length === 0 : errorCount === 0;

if (jsonMode) {
  console.log(
    JSON.stringify(
      {
        tool: 'clean-arch-gate',
        target: rootDir,
        filesScanned: files.length,
        elapsedMs: Number(elapsedMs.toFixed(2)),
        passed,
        summary: {
          errors: errorCount,
          warnings: warnCount,
          total: violations.length,
          advisories: deepHints.advisories.length,
          singleUseTinyModules: `${deepHints.metrics.singleUseTinyModules}/${deepHints.metrics.nonTestFiles}`,
        },
        violations,
        advisories: deepHints.advisories,
      },
      null,
      2
    )
  );
} else {
  console.log(`## 🏛️ Clean Architecture & Kent Beck Gate (\`clean-arch-gate\`)`);
  console.log(
    `- **Target**: \`${rootDir}\` | **Scanned**: \`${files.length}\` files in \`${elapsedMs.toFixed(2)}ms\` | **Status**: ${passed ? '✅ PASS' : '❌ FAIL'} (\`${errorCount}\` errors, \`${warnCount}\` warnings)`
  );
  if (violations.length > 0) {
    console.log(`\n| Severity | Rule | File:Line | Violation | Remediation |`);
    console.log(`|---|---|---|---|---|`);
    for (const v of violations.slice(0, 40)) {
      const safeMsg = v.message.replace(/\|/g, '\\|');
      const safeRem = v.remediation.replace(/\|/g, '\\|');
      console.log(`| **${v.severity}** | \`${v.rule}\` | \`${v.location}\` | ${v.severity}: ${safeMsg} | FIX: ${safeRem} |`);
    }
    if (violations.length > 40) {
      console.log(`\n*...and ${violations.length - 40} more violations (use \`--json\` for full list).*`);
    }
  } else {
    console.log(`- **Zero architectural boundary violations or Kent Beck hygiene blockers detected.**`);
  }
  if (deepHints.advisories.length > 0) {
    console.log(`\n### Deep-Module Advisories (WARN-only, non-blocking · singleUseTinyModules=${deepHints.metrics.singleUseTinyModules}/${deepHints.metrics.nonTestFiles})`);
    for (const a of deepHints.advisories.slice(0, 15)) {
      console.log(`- [WARN] \`${a.rule}\` \`${a.location}\` — ${a.message} → ${a.remediation}`);
    }
  }
}

process.exit(passed ? 0 : 1);
