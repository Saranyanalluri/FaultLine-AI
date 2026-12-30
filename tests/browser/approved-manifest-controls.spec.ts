import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const BACKEND_URL = process.env.FAULTLINE_E2E_APPROVED_BACKEND_URL;

async function connect(page: Page, url: string) {
  await page.goto('/settings');
  await page.getByLabel('API base URL draft').fill(url);
  await page.getByRole('button', { name: 'Check connection' }).click();
  await expect(page.getByText('Backend responded').first()).toBeVisible();
  await page.getByRole('button', { name: 'Use live backend' }).click();
  await expect(page.getByText('Live backend mode active').first()).toBeVisible();
}

interface Scenario {
  runId: string;
  digest: string;
  config: Record<string, unknown>;
}

test.describe('operator-approved controls against FastAPI with mock inference', () => {
  test.skip(!BACKEND_URL, 'Set FAULTLINE_E2E_APPROVED_BACKEND_URL to the approved-manifest mock fixture.');

  test('uses operation capabilities, requires manifest approval, and preserves workspace isolation', async ({ page, request }) => {
    const backend = BACKEND_URL!;
    const fixture = async (): Promise<{ generationCalls: number; correction: Scenario; fairness: Scenario }> => {
      const res = await request.get(`${backend}/__browser_fixture`);
      expect(res.ok()).toBe(true);
      return res.json();
    };
    const initial = await fixture();
    let submissions = 0;
    page.on('request', (req) => {
      if (req.method() === 'POST' && /\/(minimizer\/runs|correction\/runs|fairness\/audits)$/.test(req.url())) {
        submissions += 1;
      }
    });
    await connect(page, backend);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });

    await nav.getByRole('link', { name: 'Failure Minimizer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Run Minimization' })).toBeDisabled();
    await expect(page.getByText('Live HTTP minimization is unavailable. Saved results remain accessible.')).toBeVisible();
    await expect(page.getByLabel('Case ID').first()).toHaveValue('ref-basic-contradictory');
    expect(submissions).toBe(0);

    await nav.getByRole('link', { name: 'Correction Lab', exact: true }).click();
    await expect(page.getByLabel('Correction cohort run')).toHaveValue('e2e-corr-001');
    await page.getByLabel('Source failure case ID').selectOption(String(initial.correction.config.sourceCaseId));
    await page.getByLabel('Guidance rule title').fill(String(initial.correction.config.guidanceTitle));
    await page.getByLabel('Target failure category').selectOption(String(initial.correction.config.targetCategoryId));
    await page.getByLabel(/^Corrective guidance rule/).fill(String(initial.correction.config.ruleText));
    await page.getByLabel('Max retries').fill('0');
    await page.getByLabel('Max target model calls').fill('2');
    await page.getByLabel('Max Z3 solver calls').fill(String(initial.correction.config.maxSolverCalls));
    const correction = page.getByRole('button', { name: 'Run Correction Evaluation' });
    const digest = page.getByLabel('Approved manifest SHA-256');
    await expect(digest).toBeVisible();
    await expect(correction).toBeDisabled();
    await digest.fill('not-a-digest');
    await expect(page.getByText('Enter a 64-character hexadecimal digest.')).toBeVisible();
    await expect(correction).toBeDisabled();
    expect(submissions).toBe(0);

    await digest.fill('f'.repeat(64));
    await correction.click();
    await expect(page.getByRole('alert').filter({ hasText: 'An operator-approved inference manifest is required.' })).toBeVisible();
    expect((await fixture()).generationCalls).toBe(initial.generationCalls);
    await expect(page.getByRole('heading', { name: 'Approved browser correction', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Correction cohort run')).toHaveValue('e2e-corr-001');

    await digest.fill(initial.correction.digest);
    const correctionRequest = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/correction/runs'));
    await correction.click();
    expect((await correctionRequest).headers()['x-faultline-manifest-sha256']).toBe(initial.correction.digest);
    await expect(page.getByLabel('Correction cohort run')).toHaveValue(initial.correction.runId);
    await expect(digest).toHaveValue('');
    await expect(correction).toBeDisabled();
    expect((await fixture()).generationCalls).toBe(initial.generationCalls + 2);

    await nav.getByRole('link', { name: 'Fairness Auditor', exact: true }).click();
    for (const name of ['Gender label', 'Region / locale label', 'Institution prestige cue']) {
      await page.getByRole('button', { name, exact: true }).click();
    }
    await page.getByLabel('Pairs per attribute').fill('1');
    await page.getByLabel('Max target model calls').fill('2');
    await page.getByLabel('Max Z3 solver calls').fill('2');
    const fairness = page.getByRole('button', { name: 'Run Fairness Audit' });
    await expect(digest).toHaveValue('');
    await expect(fairness).toBeDisabled();

    await digest.fill(initial.correction.digest);
    await fairness.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Request, budgets, model or inference settings differ' })).toBeVisible();
    expect((await fixture()).generationCalls).toBe(initial.generationCalls + 2);

    await digest.fill(initial.fairness.digest);
    const fairnessRequest = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/fairness/audits'));
    await fairness.click();
    expect((await fairnessRequest).headers()['x-faultline-manifest-sha256']).toBe(initial.fairness.digest);
    await expect(page.getByLabel('Counterfactual audit set')).toHaveValue(initial.fairness.runId);
    expect((await fixture()).generationCalls).toBe(initial.generationCalls + 4);

    await digest.fill(initial.fairness.digest);
    await fairness.click();
    await expect(page.getByRole('alert').filter({ hasText: 'The approved run was already opened' })).toBeVisible();
    await expect(page.getByLabel('Counterfactual audit set')).toHaveValue(initial.fairness.runId);
    expect((await fixture()).generationCalls).toBe(initial.generationCalls + 4);

    await page.reload();
    await expect(digest).toHaveCount(0);
    await expect(fairness).toBeDisabled();
    expect(await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage })))
      .not.toContain(initial.fairness.digest);
  });
});
