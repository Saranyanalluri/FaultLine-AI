import { expect, test } from '@playwright/test';

const BACKEND_URL = process.env.FAULTLINE_E2E_BACKEND_URL ?? 'http://127.0.0.1:8000';

/**
 * Full-stack verification against a REAL local FastAPI server launched with
 * `--mock-e2e` (Z3 formal oracle + controlled mocked inference labeled
 * DEMO_FIXTURE). Skipped automatically when no E2E backend URL is provided.
 */
test.describe('full-stack live backend integration (controlled mock E2E)', () => {
  test.skip(
    !process.env.FAULTLINE_E2E_BACKEND_URL,
    'Set FAULTLINE_E2E_BACKEND_URL to run against a live local FastAPI server.',
  );

  test('connects via System Settings and loads all backend-driven routes without demo fallback', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    const nav = page.getByRole('navigation', { name: 'Primary navigation' });

    await page.goto('/settings');
    await page.getByLabel('API base URL draft').fill(BACKEND_URL);
    await page.getByRole('button', { name: 'Check connection' }).click();
    await expect(page.getByText('Backend responded').first()).toBeVisible();
    await page.getByRole('button', { name: 'Use live backend' }).click();
    await expect(page.getByText('Live backend mode active').first()).toBeVisible();

    // Workspace mode must never activate the client-only DEMO_FIXTURES banner
    await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();

    // Command Center (real HTTP /experiments and /command-center/summary)
    await nav.getByRole('link', { name: 'Command Center', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Command Center' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Select experiment or demonstration fixture' })).toHaveValue(
      'e2e-mock-exp-001',
    );
    await expect(page.getByRole('article', { name: 'Cases Evaluated' })).toContainText('4');

    // Policy Studio & Stress Test Lab remain clean in LIVE_BACKEND mode
    await nav.getByRole('link', { name: 'Policy Studio', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Policy Studio' })).toBeVisible();
    await nav.getByRole('link', { name: 'Stress Test Lab', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Stress Test Lab' })).toBeVisible();

    // Failure Explorer -> Proof Inspector (real Z3 witness/unsat core)
    await nav.getByRole('link', { name: 'Failure Explorer', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Failure Explorer' })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();
    await page.locator('table tbody tr').first().click();
    await page.getByRole('link', { name: 'Open in Proof Inspector', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Proof Inspector' })).toBeVisible();
    await expect(page.getByText('Z3', { exact: false }).first()).toBeVisible();

    // Adaptive Arena
    await nav.getByRole('link', { name: 'Adaptive Arena', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Adaptive Arena' })).toBeVisible();
    await expect(page.getByLabel('Comparison pair')).toHaveValue('e2e-adaptive-001');

    // Failure Minimizer
    await nav.getByRole('link', { name: 'Failure Minimizer', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Failure Minimizer' })).toBeVisible();
    await expect(page.getByLabel('Case ID').first()).toHaveValue('ref-basic-contradictory');

    // Correction Lab
    await nav.getByRole('link', { name: 'Correction Lab', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Correction Lab' })).toBeVisible();
    await expect(page.getByLabel('Correction cohort run')).toHaveValue('e2e-corr-001');

    // Transfer Analysis
    await nav.getByRole('link', { name: 'Transfer Analysis', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Transfer Analysis' })).toBeVisible();
    await expect(page.getByLabel('Held-out evaluation run')).toHaveValue('e2e-tx-001');
    await expect(page.getByRole('heading', { name: 'Stored Dataset Separation & Leakage Checks' })).toBeVisible();
    await expect(page.getByText(/^Stored status /)).toBeVisible();

    // Fairness Auditor
    await nav.getByRole('link', { name: 'Fairness Auditor', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fairness Auditor' })).toBeVisible();
    await expect(page.getByLabel('Counterfactual audit set')).toHaveValue('e2e-fair-001');

    // Experiment Registry
    await nav.getByRole('link', { name: 'Experiment Registry', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Experiment Registry' })).toBeVisible();
    await expect(page.getByText('E2E Mock Verification Suite').first()).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('live backend error never falls back automatically to demo fixtures', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });

    await page.goto('/settings');
    await page.getByLabel('API base URL draft').fill(BACKEND_URL);
    await page.getByRole('button', { name: 'Check connection' }).click();
    await expect(page.getByText('Backend responded').first()).toBeVisible();
    await page.getByRole('button', { name: 'Use live backend' }).click();
    await expect(page.getByText('Live backend mode active').first()).toBeVisible();

    // Simulate backend failure after entering LIVE_BACKEND
    await page.route(`${BACKEND_URL}/failures**`, async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Simulated backend outage' }),
      });
    });

    // Simulated outage must never fall back to demo fixtures
    await nav.getByRole('link', { name: 'Failure Explorer', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Failure Explorer' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Demonstration mode notice' })).toBeHidden();
    await expect(page.locator('table tbody tr')).toHaveCount(0);
    await expect(page.getByText('Simulated backend outage').first()).toBeVisible();

    await context.close();
  });

  test('executes live-backend minimization, correction, and fairness workflows', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });

    await page.goto('/settings');
    await page.getByLabel('API base URL draft').fill(BACKEND_URL);
    await page.getByRole('button', { name: 'Check connection' }).click();
    await expect(page.getByText('Backend responded').first()).toBeVisible();
    await page.getByRole('button', { name: 'Use live backend' }).click();
    await expect(page.getByText('Live backend mode active').first()).toBeVisible();

    // Failure Minimizer: actually submit POST /minimizer/runs
    await nav.getByRole('link', { name: 'Failure Minimizer', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Failure Minimizer' })).toBeVisible();
    const minBtn = page.getByRole('button', { name: 'Run Minimization' });
    await expect(minBtn).toBeEnabled();
    await page.getByLabel('Source failing case').selectOption('ref-basic-contradictory');
    await page.getByLabel('Failure predicate').selectOption('contradiction_missed_preserved');
    await minBtn.click();
    await expect(page.getByLabel('Case ID').first()).toHaveValue('ref-basic-contradictory');
    await expect(page.getByText('Controlled mock result (DEMO_FIXTURE)', { exact: true })).toBeVisible();

    // Correction Lab: actually submit POST /correction/runs
    await nav.getByRole('link', { name: 'Correction Lab', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Correction Lab' })).toBeVisible();
    const corrBtn = page.getByRole('button', { name: 'Run Correction Evaluation' });
    await expect(corrBtn).toBeEnabled();
    await page.getByPlaceholder('Concise general principle title').fill('E2E Live Conflict Rule');
    await page.getByLabel('Source failure case ID').selectOption('ref-basic-contradictory');
    await corrBtn.click();
    await expect(page.getByRole('heading', { name: 'E2E Live Conflict Rule' })).toBeVisible();
    await expect(page.getByText('Controlled mock result (DEMO_FIXTURE)', { exact: true })).toBeVisible();

    // Fairness Auditor: actually submit POST /fairness/audits
    await nav.getByRole('link', { name: 'Fairness Auditor', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fairness Auditor' })).toBeVisible();
    const fairBtn = page.getByRole('button', { name: 'Run Fairness Audit' });
    await expect(fairBtn).toBeEnabled();
    await page.getByLabel('Pairs per attribute').fill('1');
    await fairBtn.click();
    await expect(page.getByRole('heading', { name: /Fairness Audit \(Scholarship/ })).toBeVisible();
    await expect(page.getByText('Controlled mock result (DEMO_FIXTURE)', { exact: true })).toBeVisible();

    await context.close();
  });
});
