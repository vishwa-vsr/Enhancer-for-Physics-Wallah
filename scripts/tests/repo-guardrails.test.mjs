import assert from 'node:assert/strict';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { rootDir } from './helpers.mjs';

const TIMER_CALLS = new Set([
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'requestIdleCallback',
]);

const TIMER_BUDGET_BY_FILE = {
  'src/content/engine-bridge.ts': 3,
  'src/content/index.ts': 1,
  'src/content/modules/audio/skip-silence.ts': 2,
  'src/content/modules/distractions/poll-blocker.ts': 2,
  'src/content/modules/distractions/promo-skipper.ts': 1,
  'src/content/modules/dom/observer.ts': 2,
  'src/content/modules/shortcuts/keyboard.ts': 4,
  'src/content/modules/shortcuts/space-hold.ts': 3,
  'src/content/modules/ui/autohide.ts': 1,
  'src/content/modules/ui/player-banner.ts': 1,
  'src/content/modules/ui/silence-hud.ts': 1,
  'src/content/modules/ui/slide-viewer.ts': 6,
  'src/content/modules/ui/speed-hud.ts': 3,
  'src/content/modules/video/controller.ts': 4,
  'src/content/modules/video/volume-scroll.ts': 1,
  'src/dashboard/components/AddChapterModal.tsx': 1,
  'src/dashboard/components/AddSubjectModal.tsx': 1,
  'src/dashboard/components/AddTaskDialog.tsx': 3,
  'src/dashboard/components/BackupModal.tsx': 1,
  'src/dashboard/components/SettingsView.tsx': 2,
  'src/dashboard/components/TaskItem.tsx': 2,
  'src/popup/components/Footer.tsx': 1,
  'src/popup/features/refresh/RefreshModal.tsx': 1,
  'src/popup/features/review/ReviewModal.tsx': 1,
  'src/shared/components/ConfirmDeleteButton.tsx': 1,
  'src/shared/features/settings/FocusTab.tsx': 1,
  'src/shared/features/settings/SpeedTab.tsx': 3,
};

function collectFiles(dir, extRe) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, extRe));
    else if (extRe.test(entry.name)) out.push(full);
  }
  return out;
}

function getScriptKind(filePath) {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (filePath.endsWith('.ts')) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

test('src/ has no eslint-disable directive comments', () => {
  const violations = [];
  for (const fullPath of collectFiles(path.join(rootDir, 'src'), /\.(ts|tsx|js)$/)) {
    const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
    const text = fs.readFileSync(fullPath, 'utf8');
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.JSX, text);
    let token = scanner.scan();
    while (token !== ts.SyntaxKind.EndOfFileToken) {
      if (
        token === ts.SyntaxKind.SingleLineCommentTrivia ||
        token === ts.SyntaxKind.MultiLineCommentTrivia
      ) {
        const comment = scanner.getTokenText();
        if (comment.includes('eslint-disable')) {
          const { line } = ts.getLineAndCharacterOfPosition(
            ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, false, getScriptKind(fullPath)),
            scanner.getTokenPos(),
          );
          violations.push(`${rel}:${line + 1}`);
        }
      }
      token = scanner.scan();
    }
  }
  assert.deepEqual(
    violations,
    [],
    `Found eslint-disable comments in src/:\n  - ${violations.join('\n  - ')}`,
  );
});

test('src/ timer calls match TIMER_BUDGET_BY_FILE exactly', () => {
  const overBudget = [];
  const underBudget = [];

  for (const fullPath of collectFiles(path.join(rootDir, 'src'), /\.(ts|tsx|js)$/)) {
    const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
    const text = fs.readFileSync(fullPath, 'utf8');
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, false, getScriptKind(fullPath));
    let timerCount = 0;

    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const expr = node.expression;
        if (ts.isIdentifier(expr) && TIMER_CALLS.has(expr.text)) {
          timerCount += 1;
        } else if (ts.isPropertyAccessExpression(expr) && TIMER_CALLS.has(expr.name.text)) {
          timerCount += 1;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    const allowed = TIMER_BUDGET_BY_FILE[rel] ?? 0;
    if (timerCount > allowed) {
      overBudget.push(`${rel} has ${timerCount} timers (budget: ${allowed})`);
    } else if (timerCount < allowed) {
      underBudget.push(`${rel} now has ${timerCount} timers (budget: ${allowed}) — shrink budget`);
    }
  }

  assert.deepEqual(
    overBudget,
    [],
    `New timer call(s) exceeded TIMER_BUDGET_BY_FILE:\n  - ${overBudget.join('\n  - ')}`,
  );
  assert.deepEqual(
    underBudget,
    [],
    `Timer budget is higher than actual usage:\n  - ${underBudget.join('\n  - ')}`,
  );
});

test('all package imports in src/, scripts/, and vite.config.ts are declared in package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const declaredDeps = new Set([
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ]);
  const nodeBuiltins = new Set(builtinModules.map((m) => m.replace(/^node:/, '')));
  const files = [
    ...collectFiles(path.join(rootDir, 'src'), /\.(ts|tsx|js|mjs)$/),
    ...collectFiles(path.join(rootDir, 'scripts'), /\.(js|mjs)$/),
    path.join(rootDir, 'vite.config.ts'),
  ];

  const undeclared = [];
  for (const fullPath of files) {
    const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
    const text = fs.readFileSync(fullPath, 'utf8');
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, false, getScriptKind(fullPath));

    const checkSpec = (raw) => {
      if (
        raw.startsWith('.') ||
        raw.startsWith('/') ||
        raw.startsWith('node:') ||
        nodeBuiltins.has(raw) ||
        raw.startsWith('@shared/') ||
        raw.startsWith('@popup/') ||
        raw.startsWith('@dashboard/')
      ) {
        return;
      }
      const pkgName = raw.startsWith('@') ? raw.split('/').slice(0, 2).join('/') : raw.split('/')[0];
      if (!declaredDeps.has(pkgName)) {
        undeclared.push(`${rel} -> ${pkgName}`);
      }
    };

    const visit = (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        checkSpec(node.moduleSpecifier.text);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        checkSpec(node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  assert.deepEqual(
    undeclared,
    [],
    `Found import(s) missing from package.json:\n  - ${undeclared.join('\n  - ')}`,
  );
});

test('.agents/rules/ only references existing source files', () => {
  const rulesDir = path.join(rootDir, '.agents', 'rules');
  if (!fs.existsSync(rulesDir)) return;

  const staleRefs = [];
  for (const entry of fs.readdirSync(rulesDir)) {
    if (!entry.endsWith('.md')) continue;
    const md = fs.readFileSync(path.join(rulesDir, entry), 'utf8');
    for (const match of md.matchAll(/`(src\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|css|json))`/g)) {
      const refPath = match[1];
      if (!fs.existsSync(path.join(rootDir, refPath))) {
        staleRefs.push(`.agents/rules/${entry} -> ${refPath}`);
      }
    }
  }
  assert.deepEqual(
    staleRefs,
    [],
    `.agents/rules/ references missing file(s):\n  - ${staleRefs.join('\n  - ')}`,
  );
});
