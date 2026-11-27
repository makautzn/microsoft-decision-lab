import { expect, test, type Page } from '@playwright/test';

const FINISHED = /Run finished\. \d+ of \d+ rows, 0 failed/;

async function openEvaluate(page: Page): Promise<void> {
  await page.goto('/#/evaluate?scenario=f1-order-risk-at-booking');
  await expect(page.getByRole('heading', { level: 1, name: 'Evaluate' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Questions \(2\)$/ })).toBeVisible();
}

async function chooseSample(page: Page, records: number, atOnce?: number): Promise<void> {
  await page.getByRole('textbox', { name: 'Records to run' }).fill(String(records));
  if (atOnce !== undefined)
    await page.getByRole('textbox', { name: 'Requests at once' }).fill(String(atOnce));
}

async function runSample(page: Page, records: number): Promise<void> {
  await openEvaluate(page);
  await chooseSample(page, records);
  const run = page.getByRole('button', { name: `Run on ${records} records` });
  await expect(run).toBeEnabled();
  await run.click();
  await expect(page.getByText(FINISHED).first()).toBeVisible({ timeout: 30_000 });
}

test.describe('Evaluate', () => {
  test('runs a sample of the labelled orders and measures the answers', async ({ page }) => {
    await runSample(page, 20);

    const results = page.getByRole('region', { name: 'Results' });
    await expect(results.getByRole('region', { name: 'Run summary' })).toContainText('Live calls');
    await expect(results.getByRole('region', { name: 'Run summary' })).toContainText(
      'logistics-orders-at-booking',
    );

    const fraud = results.getByRole('region', { name: 'fraud_risk' });
    await expect(fraud).toContainText('Average precision');
    await expect(fraud).toContainText('At this threshold');
    const threshold = fraud.getByRole('slider', { name: 'Flag when the probability is at least' });
    await expect(threshold).toBeVisible();
    await threshold.fill('0.9');
    await expect(fraud.getByText('90%', { exact: true }).first()).toBeVisible();

    await expect(results.getByRole('region', { name: 'booking_action' })).toContainText(
      'Confusion matrix',
    );
    const cost = results.getByRole('region', { name: 'Speed and cost' });
    await expect(cost).toContainText('Median (p50)');
    await expect(cost).toContainText('Estimated cost');
  });

  test('keeps the rows that had finished when a run is cancelled', async ({ page }) => {
    await openEvaluate(page);
    await chooseSample(page, 240, 1);
    await page.getByRole('button', { name: 'Run on 240 records' }).click();

    await expect(page.getByRole('progressbar', { name: 'Run progress' })).toBeVisible();
    await expect(page.getByText(/^[1-9]\d* of 240 rows, 0 failed/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Cancel run' }).click();

    await expect(
      page.getByText(/You cancelled the run\. The rows that had finished are kept\./).first(),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('region', { name: 'Run summary' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Run on 240 records$/ })).toBeVisible();
  });

  test('opens the scenario that was chosen and its dataset', async ({ page }) => {
    await page.goto('/#/evaluate?scenario=f4-damage-claim-triage');
    await expect(page.getByRole('heading', { level: 1, name: 'Evaluate' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Damage and loss claims/ })).toBeChecked();
    await expect(page.getByRole('heading', { name: /^Questions \(3\)$/ })).toBeVisible();
  });

  test('turns a finished run into approve, review and hold decisions on the Policy tab', async ({
    page,
  }) => {
    await page.goto('/#/policy');
    await expect(page.getByRole('heading', { level: 1, name: 'Policy' })).toBeVisible();
    await expect(page.getByText(/Policy needs a finished evaluation run/)).toBeVisible();

    await page.getByRole('button', { name: 'Open Evaluate' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Evaluate' })).toBeVisible();
    await chooseSample(page, 60);
    await page.getByRole('button', { name: 'Run on 60 records' }).click();
    await expect(page.getByText(FINISHED).first()).toBeVisible({ timeout: 30_000 });

    await page.getByRole('navigation').getByRole('link', { name: 'Policy', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Policy' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Run to use' })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'What each outcome costs' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: /^What happens to 1,000 / }),
    ).toBeVisible();
    await expect(page.getByText(/Policy needs a finished evaluation run/)).toHaveCount(0);
  });
});
