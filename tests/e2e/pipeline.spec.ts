import { expect, test, type Locator, type Page } from '@playwright/test';

const FINISHED = 'The run finished. The funnel is below.';

const region = (page: Page, name: string): Locator => page.getByRole('region', { name });
const routeThreshold = (page: Page): Locator =>
  page.getByRole('spinbutton', { name: 'Route threshold in percent' });
const summarySwitch = (page: Page): Locator =>
  page.getByRole('switch', { name: 'Investigator summary in the chain' });

async function openPipeline(page: Page, query = ''): Promise<void> {
  await page.goto(`/#/pipeline${query}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeVisible();
}

async function runOneOrder(page: Page): Promise<void> {
  await region(page, 'Try one order')
    .getByRole('button', { name: 'Run chain on this order' })
    .click();
}

test.describe('Pipeline', () => {
  test('runs the chain on one order and shows what each stage read', async ({ page }) => {
    await openPipeline(page);
    const order = region(page, 'Try one order');
    await expect(order.getByText('No order has been run yet.')).toBeVisible();

    await runOneOrder(page);

    await expect(order.getByRole('heading', { level: 3, name: /^Order ORD-\d+$/ })).toBeVisible();
    await expect(order.getByText(/^Reaches the investigator queue\./)).toBeVisible();
    await expect(order.getByText(/^3 Decision calls asked, \d+ ms in total\.$/)).toBeVisible();
    const stages = order.getByRole('list', { name: /^Stages for order ORD-\d+$/ });
    await expect(stages).toContainText('1. Route');
    await expect(stages).toContainText('2. Prioritize');
    await expect(stages).toContainText('3. Guard');
    await expect(order.getByRole('heading', { level: 3, name: 'Last run' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^Order ORD-\d+\./ })).toBeAttached();
  });

  test('Next order picks another order, and the chain runs on that one', async ({ page }) => {
    await openPipeline(page);
    const order = region(page, 'Try one order');
    const picker = order.getByRole('combobox', { name: 'Order' });
    await expect(picker).toHaveValue('ORD-000164');

    await order.getByRole('button', { name: 'Next order' }).click();
    await expect(picker).not.toHaveValue('ORD-000164');
    const next = await picker.inputValue();

    await runOneOrder(page);
    await expect(order.getByRole('heading', { level: 3, name: `Order ${next}` })).toBeVisible();
  });

  test('a stage that is switched off is not asked', async ({ page }) => {
    await openPipeline(page);
    await page.getByRole('switch', { name: 'Guard in the chain' }).uncheck();

    await runOneOrder(page);
    await expect(
      region(page, 'Try one order').getByText(/^2 Decision calls asked, \d+ ms in total\.$/),
    ).toBeVisible();
  });

  test('a threshold that settles the order at the first stage ends the chain there', async ({
    page,
  }) => {
    await openPipeline(page);
    await routeThreshold(page).fill('0');
    await expect(page.getByText('Settle as Released when approve is at least 0%')).toBeVisible();

    await runOneOrder(page);
    const order = region(page, 'Try one order');
    await expect(order.getByText(/^Released at Route\./)).toBeVisible();
    await expect(order.getByText(/^1 Decision call asked, \d+ ms in total\.$/)).toBeVisible();
  });

  test('says when the chain changed since the last run, and Reset restores the default', async ({
    page,
  }) => {
    await openPipeline(page);
    await runOneOrder(page);
    const order = region(page, 'Try one order');
    await expect(order.getByRole('heading', { level: 3, name: 'Last run' })).toBeVisible();
    await expect(order.getByText('The chain has changed since this run')).toHaveCount(0);

    await routeThreshold(page).fill('0');
    await expect(order.getByText('The chain has changed since this run')).toBeVisible();

    await page.getByRole('button', { name: 'Reset chain to its default' }).click();
    await expect(routeThreshold(page)).toHaveValue('70');
    await expect(order.getByText('The chain has changed since this run')).toHaveCount(0);
  });

  test('the address picks the preset and the picker follows it', async ({ page }) => {
    await openPipeline(page, '?preset=fraud-gate-llm');
    await expect(page.getByRole('radio', { name: 'Fraud gate with summary' })).toBeChecked();
    await expect(summarySwitch(page)).toBeChecked();

    await page.getByRole('radio', { name: 'Fraud gate', exact: true }).click();
    await expect(page).toHaveURL(/preset=fraud-gate$/);
    await expect(page.getByRole('radio', { name: 'Fraud gate', exact: true })).toBeChecked();
    await expect(summarySwitch(page)).not.toBeChecked();
  });

  test('says so when the address names a preset that does not exist', async ({ page }) => {
    await openPipeline(page, '?preset=no-such-preset');
    await expect(page.getByText('That preset does not exist')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Fraud gate', exact: true })).toBeChecked();
  });

  test('Fraud gate with summary writes a case summary with the chat model', async ({ page }) => {
    await openPipeline(page, '?preset=fraud-gate-llm');
    await runOneOrder(page);

    const order = region(page, 'Try one order');
    await expect(
      order.getByRole('heading', { level: 3, name: 'Investigator summary' }),
    ).toBeVisible();
    await expect(order.getByText(/Written by chat-dev in \d+ ms/)).toBeVisible();
  });

  test('runs a sample, then replays other thresholds without asking again', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/decide' || path === '/api/llm/respond') sent.push(path);
    });

    await openPipeline(page);
    const sample = region(page, 'Run on a sample');
    await sample.getByRole('textbox', { name: 'Orders in the sample' }).fill('20');
    await expect(
      sample.getByText(
        /^This run covers 20 of 240 orders and asks 3 stages about each: 60 requests/,
      ),
    ).toBeVisible();

    await sample.getByRole('button', { name: 'Run all stages on 20 orders' }).click();
    await expect(sample.getByRole('heading', { level: 3, name: 'Funnel' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('status').filter({ hasText: FINISHED })).toBeAttached();
    expect(sent).toHaveLength(60);

    await expect(
      sample.getByRole('heading', { level: 3, name: 'Numbers from this run' }),
    ).toBeVisible();
    const figures = sample.getByRole('table', { name: /^Figures for the 20 orders/ });
    const queue = figures.getByRole('row', { name: /^Orders reaching the investigator queue/ });
    const calls = figures.getByRole('row', { name: /^Decision calls the chain makes/ });
    await expect(queue).toContainText(/\d+ of 20 \(\d+%\)/);
    await expect(calls).toContainText(/\d+ of 60 if every stage were asked for every order/);

    await routeThreshold(page).fill('0');
    await expect(queue).toContainText('0 of 20 (0%)');
    await expect(calls).toContainText('20 of 60 if every stage were asked for every order');
    // The funnel replays the saved answers; give a request that should not exist time to show up.
    await page.waitForTimeout(300);
    expect(sent).toHaveLength(60);

    await sample.getByRole('button', { name: 'Clear the results' }).click();
    await expect(sample.getByRole('heading', { level: 3, name: 'Funnel' })).toHaveCount(0);
  });
});
