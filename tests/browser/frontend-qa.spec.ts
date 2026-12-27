import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_ROOT = path.resolve(process.cwd(), 'docs', 'qa-screenshots');

const ROUTES = [
  { path: '/', slug: 'command-center', title: 'Command Center' },
  { path: '/policies', slug: 'policy-studio', title: 'Policy Studio' },
  { path: '/stress-test', slug: 'stress-test-lab', title: 'Stress Test Lab' },
  { path: '/failures', slug: 'failure-explorer', title: 'Failure Explorer' },
  { path: '/proofs', slug: 'proof-inspector', title: 'Proof Inspector' },
  { path: '/adaptive', slug: 'adaptive-arena', title: 'Adaptive Arena' },
  { path: '/minimizer', slug: 'failure-minimizer', title: 'Failure Minimizer' },
  { path: '/correction', slug: 'correction-lab', title: 'Correction Lab' },
  { path: '/transfer', slug: 'transfer-analysis', title: 'Transfer Analysis' },
  { path: '/fairness', slug: 'fairness-auditor', title: 'Fairness Auditor' },
  { path: '/experiments', slug: 'experiment-registry', title: 'Experiment Registry' },
  { path: '/settings', slug: 'system-settings', title: 'System Settings' },
] as const;

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

function watchConsole(page: Page): { errors: string[] } {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return { errors };
}

async function assertNoPageOverflow(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const rootOverflow = document.documentElement.scrollWidth - viewportWidth;
    const offenders: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right <= viewportWidth + 1 && rect.left >= -1) continue;
      let node: HTMLElement | null = element.parentElement;
      let contained = false;
      while (node && node !== document.body) {
        const nodeStyle = getComputedStyle(node);
        if (/(auto|scroll|hidden|clip)/.test(nodeStyle.overflowX)) {
          contained = true;
          break;
        }
        node = node.parentElement;
      }
      if (!contained) {
        offenders.push(
          `${element.tagName}.${String(element.className).slice(0, 60)} left=${Math.round(rect.left)} right=${Math.round(rect.right)}`,
        );
      }
    }
    return { rootOverflow, offenders: offenders.slice(0, 10) };
  });
  expect(result.rootOverflow, 'documentElement horizontal overflow').toBeLessThanOrEqual(1);
  expect(result.offenders, 'uncontained elements outside viewport').toEqual([]);
}

async function loadDemo(page: Page): Promise<void> {
  const loadButton = page.getByRole('button', { name: 'Load Demonstration Fixtures' }).first();
  await loadButton.click();
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeVisible();
}

async function captureDownload(page: Page, trigger: () => Promise<void>): Promise<{ filename: string; content: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const filename = download.suggestedFilename();
  const downloadPath = await download.path();
  expect(downloadPath, 'download path').not.toBeNull();
  return { filename, content: fs.readFileSync(downloadPath!, 'utf8') };
}

test('all 12 routes render without console errors or layout overflow across desktop, tablet, and mobile, with screenshots', async ({ browser }) => {
  test.setTimeout(180_000);
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();
    const { errors } = watchConsole(page);
    for (const route of ROUTES) {
      await page.goto(route.path);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { level: 1, name: route.title })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await assertNoPageOverflow(page);
      expect(errors, `console errors on ${viewport.name} ${route.path}`).toEqual([]);

      const outputDir = path.join(SCREENSHOT_ROOT, viewport.name);
      fs.mkdirSync(outputDir, { recursive: true });
      await page.screenshot({
        path: path.join(outputDir, `${route.slug}.png`),
        fullPage: true,
      });
    }
    await context.close();
  }
});

test('navigation, global search, keyboard focus trapping, skip link, 404, and mobile drawer work', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Command Center' })).toBeVisible();

  // Skip link is the first keyboard stop and points to main content.
  await page.keyboard.press('Tab');
  const focusedTag = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    cls: document.activeElement?.className ?? '',
    href: document.activeElement?.getAttribute('href'),
  }));
  expect(focusedTag.href).toBe('#main-content');
  expect(focusedTag.cls).toContain('skip-link');

  // Sidebar navigation and arrow-key movement.
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  const policyLink = nav.getByRole('link', { name: 'Policy Studio' });
  await policyLink.click();
  await expect(page).toHaveURL(/\/policies$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Policy Studio' })).toBeVisible();

  const firstLink = nav.locator('a[href]').first();
  await firstLink.focus();
  await page.keyboard.press('ArrowDown');
  const moved = await page.evaluate(() => document.activeElement?.getAttribute('href'));
  expect(moved).not.toBe('/');

  // Global search dialog via Ctrl+K and keyboard selection.
  await page.keyboard.press('Control+K');
  const searchDialog = page.getByRole('dialog', { name: 'Search modules' });
  await expect(searchDialog).toBeVisible();
  const searchInput = page.getByLabel('Filter navigation destinations');
  await expect(searchInput).toBeFocused();
  await searchInput.fill('unsat core');
  await expect(searchDialog.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/proofs$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Proof Inspector' })).toBeVisible();

  // System Info dialog: focus trap and Escape to close.
  await page.getByRole('button', { name: 'System Information' }).click();
  const infoDialog = page.getByRole('dialog', { name: 'System Information' });
  await expect(infoDialog).toBeVisible();
  await expect(infoDialog).toContainText('F12 — Frontend Handover and Backend Preparation');
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
    expect(inside, 'focus stays inside System Information dialog').toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(infoDialog).toBeHidden();

  // 404 route.
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveTitle('Page not found — FaultLine AI');
  expect(errors).toEqual([]);
  await context.close();

  // Mobile drawer navigation.
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobilePage = await mobileContext.newPage();
  const mobileErrors = watchConsole(mobilePage);
  await mobilePage.goto('/');
  await expect(mobilePage.getByRole('heading', { level: 1, name: 'Command Center' })).toBeVisible();
  await mobilePage.getByRole('button', { name: 'Open navigation menu' }).click();
  const drawer = mobilePage.getByRole('dialog', { name: 'FaultLine AI' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('link', { name: 'Failure Explorer' }).click();
  await expect(mobilePage).toHaveURL(/\/failures$/);
  await expect(drawer).toBeHidden();
  expect(mobileErrors.errors).toEqual([]);
  await mobileContext.close();
});

test('preview/demo isolation: demo is opt-in, not persisted, and exports are credential-free', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('http://localhost:4173')) {
      externalRequests.push(url);
    }
  });

  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();

  await page.goto('/failures');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();
  await expect(page.getByText('No failure evidence records available')).toBeVisible();
  await expect(page.locator('table tbody tr')).toHaveCount(0);

  await loadDemo(page);
  await expect(page.getByText('DEMO_FIXTURE — not executed').first()).toBeVisible();
  await expect(page.locator('table tbody tr')).not.toHaveCount(0);

  // Workspace mode must not be written to localStorage.
  const storageValues = await page.evaluate(() =>
    Object.keys(localStorage).map((key) => `${key}=${localStorage.getItem(key) ?? ''}`),
  );
  expect(storageValues.some((entry) => entry.includes('DEMO_FIXTURES'))).toBe(false);

  // Reload returns to non-persisted preview mode.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();
  await expect(page.getByText('No failure evidence records available')).toBeVisible();

  // Settings demo switch and exit.
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Enter demonstration mode' }).click();
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeVisible();
  await page.getByRole('region', { name: 'Demonstration mode notice' }).getByRole('button', { name: 'Exit demo mode' }).click();
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();

  // Demo export dialog and download.
  await page.goto('/failures');
  await loadDemo(page);
  await page.getByRole('button', { name: 'Export Evidence' }).first().click();
  const exportDialog = page.getByRole('dialog', { name: /Export Case Evidence/ });
  await expect(exportDialog).toBeVisible();
  await expect(exportDialog).toContainText('credentialsExcluded');
  await expect(exportDialog).toContainText('DEMO_FIXTURE');
  const download = await captureDownload(page, async () => {
    await exportDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(download.filename.startsWith('demo-')).toBe(true);
  const payload = JSON.parse(download.content) as Record<string, unknown>;
  expect(payload.credentialsExcluded).toBe(true);
  expect(download.content.toLowerCase()).not.toContain('apikey');
  await exportDialog.getByRole('button', { name: 'Close dialog' }).click();

  expect(externalRequests).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});

test('disconnected backend behavior: invalid URLs are rejected and failed health checks stay in preview', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const backendRequests: string[] = [];
  await page.route('http://127.0.0.1:8000/**', async (route) => {
    backendRequests.push(route.request().url());
    await route.abort('connectionrefused');
  });
  const { errors } = watchConsole(page);

  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(backendRequests).toEqual([]);

  await page.goto('/settings');
  const urlInput = page.getByLabel('API base URL draft');
  await urlInput.fill('ftp://localhost:21');
  await page.getByRole('button', { name: 'Save endpoint URL' }).click();
  await expect(page.getByText('Enter a valid http:// or https:// URL, or leave blank for frontend preview.')).toBeVisible();
  expect(backendRequests).toEqual([]);

  await urlInput.fill('http://127.0.0.1:8000');
  await page.getByRole('button', { name: 'Check connection' }).click();
  await expect(page.getByText('Backend not connected').first()).toBeVisible();
  expect(backendRequests.length).toBeGreaterThan(0);
  await expect(page.getByText('Frontend preview').first()).toBeVisible();

  await page.goto('/failures');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();
  await expect(page.getByText('No failure evidence records available')).toBeVisible();

  // Failed fetch produces one expected browser resource error.
  expect(errors.every((entry) => entry.includes('Failed to load resource') || entry.includes('net::ERR'))).toBe(true);
  await context.close();
});

test('policy studio: search, new draft save, import rejection, tabs, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  await page.goto('/policies');
  await page.waitForLoadState('networkidle');

  await page.getByLabel('Search policy library').fill('Recruitment');
  await expect(page.getByRole('button', { name: /Reset editor to Recruitment — Synthetic Screening/ })).toBeVisible();
  await page.getByLabel('Search policy library').fill('');

  await page.getByRole('button', { name: 'New Policy' }).click();
  await expect(page.getByText('Created new local draft').first()).toBeVisible();
  await page.getByRole('button', { name: /^Save (as Local )?Draft$/ }).click();
  await expect(page.getByText('Draft saved locally').first()).toBeVisible();
  const storedDrafts = await page.evaluate(() => localStorage.getItem('faultline.policyDrafts.v1') ?? '');
  expect(storedDrafts).toContain('Untitled Synthetic Policy');

  await page.getByRole('button', { name: 'Import Policy' }).click();
  const importDialog = page.getByRole('dialog', { name: 'Import Policy JSON' });
  await expect(importDialog).toBeVisible();
  await importDialog.getByLabel('Or paste versioned Policy JSON').fill('{}');
  await importDialog.getByRole('button', { name: 'Validate & import' }).click();
  await expect(importDialog.getByText('Import rejected')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(importDialog).toBeHidden();

  const factsTab = page.getByRole('tab', { name: 'Applicant Facts', exact: true });
  await factsTab.click();
  await expect(factsTab).toHaveAttribute('aria-selected', 'true');
  const naturalLanguageTab = page.getByRole('tab', { name: 'Natural Language', exact: true });
  await naturalLanguageTab.click();
  await expect(naturalLanguageTab).toHaveAttribute('aria-selected', 'true');

  const download = await captureDownload(page, async () => {
    await page.getByRole('button', { name: 'Export Policy' }).click();
  });
  expect(download.filename.endsWith('.json')).toBe(true);
  const parsed = JSON.parse(download.content) as Record<string, unknown>;
  expect(Object.keys(parsed).length).toBeGreaterThan(0);
  expect(download.content.toLowerCase()).not.toContain('apikey');
  expect(errors).toEqual([]);
  await context.close();
});

test('stress test lab: validation, prompt inspector, save/reset dialogs, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  await page.goto('/stress-test');
  await page.waitForLoadState('networkidle');

  await expect(page.getByRole('button', { name: 'Run Experiment' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Prompt Inspector' }).click();
  await expect(page.getByText('Deterministic prompt preview — not sent to a model.').first()).toBeVisible();

  await page.getByRole('button', { name: 'Save Configuration' }).click();
  await expect(page.getByText('Configuration saved locally').first()).toBeVisible();
  await page.getByRole('button', { name: 'Reset Configuration' }).click();
  const resetDialog = page.getByRole('dialog', { name: 'Reset experiment configuration?' });
  await expect(resetDialog).toBeVisible();
  await resetDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(resetDialog).toBeHidden();

  const download = await captureDownload(page, async () => {
    await page.getByRole('button', { name: 'Export Configuration' }).click();
  });
  expect(download.filename.endsWith('.experiment.json')).toBe(true);
  const parsed = JSON.parse(download.content) as Record<string, unknown>;
  expect(Object.keys(parsed).length).toBeGreaterThan(0);
  expect(download.content.toLowerCase()).not.toContain('apikey');
  expect(download.content.toLowerCase()).not.toContain('password');
  expect(errors).toEqual([]);
  await context.close();
});

test('failure explorer: demo filters, case detail tabs, deep links, not-found guard, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  await page.goto('/failures');
  await loadDemo(page);

  const rows = page.locator('table tbody tr');
  const initialCount = await rows.count();
  expect(initialCount).toBeGreaterThan(1);
  await page.getByRole('textbox', { name: 'Search' }).fill('DEMO-A-014');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('DEMO-A-014');

  await page.getByLabel('Classification').selectOption({ label: 'All classifications' });
  await page.getByRole('button', { name: 'Reset Filters' }).click();
  await expect(rows).not.toHaveCount(1);

  await page.getByRole('textbox', { name: 'Search' }).fill('DEMO-A-027');
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await expect(page).toHaveURL(/case=DEMO-A-027/);
  await expect(page.getByRole('button', { name: 'Close detail inspector' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Formal Evidence', exact: true }).click();
  await expect(page.getByRole('tabpanel')).toBeVisible();
  await page.getByRole('tab', { name: 'Reproducibility', exact: true }).click();
  await expect(page.getByRole('tabpanel')).toBeVisible();

  await page.getByRole('link', { name: 'Open in Proof Inspector' }).click();
  await expect(page).toHaveURL(/\/proofs\?case=DEMO-A-027$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Proof Inspector' })).toBeVisible();

  await page.goto('/failures?case=NOPE-999');
  await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();
  await loadDemo(page);
  await expect(page.getByRole('alert')).toContainText('was not found');
  await expect(page.getByRole('alert')).toContainText('No substitute case was silently loaded');

  await page.goto('/failures');
  await loadDemo(page);
  await page.getByRole('button', { name: 'Export Evidence' }).first().click();
  const exportDialog = page.getByRole('dialog', { name: /Export Case Evidence/ });
  await expect(exportDialog).toBeVisible();
  const download = await captureDownload(page, async () => {
    await exportDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(download.filename.startsWith('demo-')).toBe(true);
  const payload = JSON.parse(download.content) as Record<string, unknown>;
  expect(payload.credentialsExcluded).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('proof inspector: case selection, raw evidence tabs, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  await page.goto('/proofs');
  await loadDemo(page);

  await page.getByLabel('Case ID').selectOption('DEMO-A-027');
  await expect(page.getByLabel('Case ID')).toHaveValue('DEMO-A-027');
  await expect(page.getByRole('tab', { name: 'Metadata', exact: true })).toBeVisible();
  for (const tabName of ['Solver Response', 'Witness JSON', 'Unsat Core JSON', 'Diagnostics']) {
    await page.getByRole('tab', { name: tabName, exact: true }).click();
    await expect(page.getByRole('tabpanel')).toBeVisible();
  }
  await page.getByRole('tab', { name: 'Metadata', exact: true }).click();

  await page.getByRole('button', { name: 'Export Evidence' }).first().click();
  const exportDialog = page.getByRole('dialog', { name: /Export Case Evidence — DEMO-A-027/ });
  await expect(exportDialog).toBeVisible();
  const download = await captureDownload(page, async () => {
    await exportDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(download.filename.startsWith('demo-')).toBe(true);
  const payload = JSON.parse(download.content) as Record<string, unknown>;
  expect(payload.credentialsExcluded).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('adaptive arena and failure minimizer: dataset switch, search, table view, and exports', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);

  await page.goto('/adaptive');
  await loadDemo(page);
  const pairSelect = page.getByLabel('Comparison pair');
  await pairSelect.selectOption({ index: 1 });
  await expect(pairSelect).toHaveValue('demo-cmp-beta');
  await expect(page.getByText(/Zero-Delta Tie/i).filter({ visible: true }).first()).toBeVisible();
  await page.getByLabel('Search decisions').fill('DEMO');
  await page.getByRole('button', { name: 'Table view' }).first().click();
  await expect(page.locator('table').first()).toBeVisible();
  await page.getByRole('button', { name: 'Export Comparison' }).click();
  const adaptiveDialog = page.getByRole('dialog', { name: /Export Adaptive Comparison/ });
  await expect(adaptiveDialog).toBeVisible();
  const adaptiveDownload = await captureDownload(page, async () => {
    await adaptiveDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(adaptiveDownload.filename.startsWith('demo-')).toBe(true);
  const adaptivePayload = JSON.parse(adaptiveDownload.content) as Record<string, unknown>;
  expect(adaptivePayload.credentialsExcluded).toBe(true);

  await page.goto('/minimizer');
  await loadDemo(page);
  await expect(page.getByRole('button', { name: 'Run Minimization' })).toBeDisabled();
  await page.getByLabel('Case ID').first().selectOption('DEMO-A-027');
  await page.getByRole('button', { name: 'Export Reduction' }).click();
  const minimizerDialog = page.getByRole('dialog', { name: /Export Minimization Record — DEMO-A-027/ });
  await expect(minimizerDialog).toBeVisible();
  const minimizerDownload = await captureDownload(page, async () => {
    await minimizerDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(minimizerDownload.filename.startsWith('demo-')).toBe(true);
  const minimizerPayload = JSON.parse(minimizerDownload.content) as Record<string, unknown>;
  expect(minimizerPayload.credentialsExcluded).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('correction lab and transfer analysis: forms, filters, dataset switch, and exports', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);

  await page.goto('/correction');
  await loadDemo(page);
  await expect(page.getByRole('button', { name: 'Run Correction Evaluation' })).toBeDisabled();
  await page.getByPlaceholder('Concise general principle title').fill('Illustrative browser QA guidance');
  await page.getByRole('button', { name: 'DEMO-A-027', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Case Comparison — DEMO-A-027/ })).toBeVisible();
  await page.getByPlaceholder('Case ID, policy, guidance...').fill('DEMO-A-014');
  await expect(page.getByPlaceholder('Case ID, policy, guidance...')).toHaveValue('DEMO-A-014');
  await page.getByRole('button', { name: 'Export Run' }).click();
  const correctionDialog = page.getByRole('dialog', { name: /Export Correction Run/ });
  await expect(correctionDialog).toBeVisible();
  const correctionDownload = await captureDownload(page, async () => {
    await correctionDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(correctionDownload.filename.startsWith('demo-')).toBe(true);
  const correctionPayload = JSON.parse(correctionDownload.content) as Record<string, unknown>;
  expect(correctionPayload.credentialsExcluded).toBe(true);

  await page.goto('/transfer');
  await loadDemo(page);
  const runSelect = page.getByLabel('Held-out evaluation run');
  await runSelect.selectOption({ index: 2 });
  await expect(page.getByText(/Negative|−5\.2|-5\.2/i).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Table view' }).first().click();
  await expect(page.locator('table').first()).toBeVisible();
  await page.getByRole('button', { name: 'Export Analysis' }).click();
  const transferDialog = page.getByRole('dialog', { name: /Export Transfer/ });
  await expect(transferDialog).toBeVisible();
  const transferDownload = await captureDownload(page, async () => {
    await transferDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(transferDownload.filename.startsWith('demo-')).toBe(true);
  const transferPayload = JSON.parse(transferDownload.content) as Record<string, unknown>;
  expect(transferPayload.credentialsExcluded).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('fairness auditor: pair filtering, table view, pair inspector, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  await page.goto('/fairness');
  await loadDemo(page);
  await expect(page.getByRole('button', { name: 'Run Fairness Audit' })).toBeDisabled();

  await page.getByLabel('Search pairs').fill('DEMO-F-001');
  await expect(page.getByRole('button', { name: 'DEMO-F-001', exact: true })).toBeVisible();
  await page.getByLabel('Filter attribute').selectOption({ label: 'All perturbed attributes' });
  await page.getByRole('button', { name: 'Table view' }).first().click();
  await expect(page.locator('table').first()).toBeVisible();
  await page.getByRole('button', { name: 'Export Audit' }).click();
  const auditDialog = page.getByRole('dialog', { name: /Export Fairness Audit/ });
  await expect(auditDialog).toBeVisible();
  const download = await captureDownload(page, async () => {
    await auditDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(download.filename.startsWith('demo-')).toBe(true);
  const payload = JSON.parse(download.content) as Record<string, unknown>;
  expect(payload.credentialsExcluded).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('experiment registry: search, filters, detail inspector, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { errors } = watchConsole(page);
  await page.goto('/experiments');
  await loadDemo(page);

  await page.getByPlaceholder('Search ID, title, model, policy, or tag…').fill('demo-exp-alpha');
  await expect(page.getByRole('button', { name: 'Selected' }).or(page.getByRole('button', { name: 'Details' })).first()).toBeVisible();
  await page.getByLabel('Status').selectOption({ label: 'All statuses' });

  await page.getByRole('button', { name: 'Export JSON' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export Registry Record (JSON)' });
  await expect(exportDialog).toBeVisible();
  const download = await captureDownload(page, async () => {
    await exportDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(download.filename.startsWith('demo-')).toBe(true);
  const payload = JSON.parse(download.content) as Record<string, unknown>;
  expect(payload.credentialsExcluded).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('route-level lazy loading shows a Suspense fallback while a module chunk loads', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  let releaseChunk: (() => void) | undefined;
  const chunkGate = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  await page.route(/PolicyStudioPage-.*\.js$/, async (route) => {
    await chunkGate;
    await route.continue();
  });
  await page.goto('/policies');
  await expect(page.getByText('Loading module')).toBeVisible();
  releaseChunk?.();
  await expect(page.getByRole('heading', { level: 1, name: 'Policy Studio' })).toBeVisible();
  await context.close();
});

test('reduced motion media query, manual override, and live primary button contrast meet accessibility checks', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const durationSeconds = async (selector: string): Promise<number> =>
    page.evaluate((target) => {
      const element = document.querySelector(target);
      if (!element) return Number.POSITIVE_INFINITY;
      const raw = getComputedStyle(element).transitionDuration.split(',')[0]?.trim() ?? '0s';
      const value = parseFloat(raw);
      return raw.endsWith('ms') ? value / 1000 : value;
    }, selector);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Command Center' })).toBeVisible();
  expect(await durationSeconds('nav a')).toBeLessThanOrEqual(0.0001);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/settings');
  const normalDuration = await durationSeconds('nav a');
  expect(normalDuration).toBeGreaterThan(0.0001);
  await page.getByLabel('Force reduced motion').check();
  expect(await durationSeconds('nav a')).toBeLessThanOrEqual(0.0001);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Command Center' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Stress Test' })).toBeVisible();
  const contrast = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((el) => el.textContent?.includes('New Stress Test'));
    if (!button) return 0;
    const style = getComputedStyle(button);
    const parse = (value: string) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return [0, 0, 0] as const;
      const parts = match[1]!.split(',').map((part) => parseFloat(part.trim()));
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0] as const;
    };
    const luminance = ([r, g, b]: readonly [number, number, number]) => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const foreground = luminance(parse(style.color));
    const background = luminance(parse(style.backgroundColor));
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);

  await page.goto('/adaptive');
  await page.getByRole('button', { name: 'Load Demonstration Fixtures' }).first().click();
  const legend = page.locator('.recharts-legend-item-text').first();
  await expect(legend).toBeVisible();
  const legendContrast = await legend.evaluate((element) => {
    const parse = (value: string) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1]!.split(',').map((part) => parseFloat(part.trim()));
      return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: parts[3] ?? 1 };
    };
    const luminance = (color: { r: number; g: number; b: number }) => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };
    const foreground = parse(getComputedStyle(element).color);
    if (!foreground) return 0;
    let node: Element | null = element;
    let background = { r: 9, g: 11, b: 16 };
    while (node) {
      const candidate = parse(getComputedStyle(node).backgroundColor);
      if (candidate && candidate.a >= 0.99) {
        background = candidate;
        break;
      }
      node = node.parentElement;
    }
    const light = luminance(foreground);
    const dark = luminance(background);
    return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
  });
  expect(legendContrast).toBeGreaterThanOrEqual(4.5);
  await context.close();
});

test('system settings: preferences, validation, connection probe, reset confirmation, diagnostics, and export', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.route('http://127.0.0.1:8000/**', (route) => route.abort('connectionrefused'));
  const { errors } = watchConsole(page);
  await page.goto('/settings');
  await page.waitForLoadState('networkidle');

  await page.getByLabel('Sidebar layout').selectOption('collapsed');
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'false');
  await page.getByLabel('Force reduced motion').check();
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  const prefs = await page.evaluate(() => localStorage.getItem('faultline.preferences.v1') ?? '');
  expect(prefs).toContain('"sidebarCollapsed":true');
  expect(prefs).toContain('"reducedMotionOverride":true');

  await page.getByLabel('API base URL draft').fill('http://127.0.0.1:8000');
  await page.getByRole('button', { name: 'Save endpoint URL' }).click();
  await expect(page.getByText('Backend URL saved locally').first()).toBeVisible();
  await page.getByRole('button', { name: 'Check connection' }).click();
  await expect(page.getByText('Backend not connected').first()).toBeVisible();

  await page.getByRole('button', { name: 'Reset preferences' }).click();
  const confirmDialog = page.getByRole('dialog', { name: 'Reset local preferences?' });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Reset preferences' }).click();
  await expect(page.getByText('Preferences reset').first()).toBeVisible();
  await expect(page.getByLabel('API base URL draft')).toHaveValue('');

  await page.getByRole('button', { name: 'Re-run checks' }).click();
  await expect(page.getByText('Unavailable').first()).toBeVisible();

  await page.getByRole('button', { name: 'Export settings JSON' }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export Settings Metadata (JSON)' });
  await expect(exportDialog).toBeVisible();
  const download = await captureDownload(page, async () => {
    await exportDialog.getByRole('button', { name: 'Download JSON' }).click();
  });
  expect(download.filename).toBe('faultline-settings-metadata.json');
  const payload = JSON.parse(download.content) as Record<string, unknown>;
  expect(payload.credentialsExcluded).toBe(true);

  // Failed fetch produces one expected browser resource error.
  expect(errors.every((entry) => entry.includes('Failed to load resource') || entry.includes('net::ERR'))).toBe(true);
  await context.close();
});
