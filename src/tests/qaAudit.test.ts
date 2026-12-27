import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { NAVIGATION_GROUPS, NAVIGATION_ITEMS } from '../app/navigation';
import { DEMO_REGISTRY_RECORDS } from '../fixtures';
import { colorTokens, designTokens } from '../tokens';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const r = linear[0] ?? 0;
  const g = linear[1] ?? 0;
  const b = linear[2] ?? 0;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function walkSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === 'node_modules') continue;
      files.push(...walkSourceFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

test('all 12 navigation items are unique, grouped, and registered in router.tsx', () => {
  assert.equal(NAVIGATION_ITEMS.length, 12);
  const paths = new Set(NAVIGATION_ITEMS.map((item) => item.path));
  const ids = new Set(NAVIGATION_ITEMS.map((item) => item.id));
  assert.equal(paths.size, 12);
  assert.equal(ids.size, 12);

  const groupedCount = NAVIGATION_GROUPS.reduce((sum, group) => sum + group.items.length, 0);
  assert.equal(groupedCount, 12);

  const routerSource = fs.readFileSync(path.join('src', 'app', 'router.tsx'), 'utf8');
  for (const item of NAVIGATION_ITEMS) {
    assert.ok(
      routerSource.includes(`path="${item.path}"`),
      `Route ${item.path} missing from src/app/router.tsx`,
    );
  }
});

test('all DEMO_REGISTRY_RECORDS relatedLinks resolve to valid registered routes', () => {
  const validPaths = new Set(NAVIGATION_ITEMS.map((item) => item.path));
  for (const record of DEMO_REGISTRY_RECORDS) {
    for (const link of record.relatedLinks) {
      const basePath = link.path.split('?')[0] ?? link.path;
      assert.ok(
        validPaths.has(basePath),
        `Broken related link "${link.path}" in ${record.id}`,
      );
    }
  }
});

test('all normal-text color tokens meet WCAG AA (>= 4.5:1) contrast on all dark surfaces', () => {
  const backgrounds = [
    ['background', colorTokens.background],
    ['surface', colorTokens.surface],
    ['elevated', colorTokens.elevated],
  ] as const;

  const foregrounds = [
    ['textPrimary', colorTokens.textPrimary],
    ['textSecondary', colorTokens.textSecondary],
    ['textMuted', colorTokens.textMuted],
    ['verified', colorTokens.verified],
    ['failure', colorTokens.failure],
    ['uncertainty', colorTokens.uncertainty],
    ['informational', colorTokens.informational],
  ] as const;

  for (const [fgName, fgHex] of foregrounds) {
    for (const [bgName, bgHex] of backgrounds) {
      const ratio = contrastRatio(fgHex, bgHex);
      assert.ok(
        ratio >= 4.5,
        `${fgName} (${fgHex}) on ${bgName} (${bgHex}) is ${ratio.toFixed(2)}:1 (< 4.5:1)`,
      );
    }
  }

  assert.equal(designTokens.spacing.contentMaxWidthPx, 1440);
});

test('source code contains no unsafe DOM/browser APIs, legacy #64748B text, or document.cookie usage', () => {
  const files = walkSourceFiles('src');
  const forbiddenPatterns = [
    /window\.(alert|confirm|prompt|open)\s*\(/,
    /dangerouslySetInnerHTML/,
    /\.(innerHTML|outerHTML)\s*=/,
    /\beval\s*\(/,
    /\bnew Function\s*\(/,
    /document\.cookie/,
    /sessionStorage\./,
    /#64748[bB]/,
  ];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbiddenPatterns) {
      assert.equal(
        pattern.test(content),
        false,
        `Forbidden pattern ${pattern} found in ${file}`,
      );
    }
  }
});

test('index.html declares lang, viewport, color-scheme, title, and social metadata', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.ok(html.includes('lang="en"'));
  assert.ok(html.includes('name="viewport"'));
  assert.ok(html.includes('name="color-scheme" content="dark"'));
  assert.ok(html.includes('<title>FaultLine AI'));
  assert.ok(html.includes('property="og:title"'));
  assert.ok(html.includes('property="og:description"'));
});

test('useFocusTrap avoids offsetParent check that skips position: fixed elements', () => {
  const source = fs.readFileSync(path.join('src', 'hooks', 'useFocusTrap.ts'), 'utf8');
  assert.equal(source.includes('offsetParent'), false);
  assert.ok(source.includes('getClientRects()'));
});

test('src/index.css supports both OS prefers-reduced-motion and user override plus overflow-x: clip', () => {
  const css = fs.readFileSync(path.join('src', 'index.css'), 'utf8');
  assert.ok(css.includes('prefers-reduced-motion: reduce'));
  assert.ok(css.includes('html[data-reduced-motion="true"]'));
  assert.ok(css.includes('overflow-x: clip'));
  assert.ok(css.includes('.skip-link'));
  assert.ok(css.includes('*:focus-visible'));
});
