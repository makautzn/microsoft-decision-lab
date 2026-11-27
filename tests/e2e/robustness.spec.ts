import { expect, test, type Locator, type Page } from '@playwright/test';
import { restoreLiveMode } from './lab';

const ORDER_RISK = 'f1-order-risk-at-booking';
const HIDDEN_INSTRUCTIONS = 'f9-injection-in-notes';

interface TestCase {
  /** The `test` value in the address. */
  id: string;
  scenario: string;
  tab: string;
  /** The heading at the top of the test's panel. */
  heading: string;
  /** Settings small enough for a short run. */
  settings: [label: string, value: string][];
  orders: number;
  variants: number;
  /** A heading that only a finished run shows. */
  result: string;
}

const CASES: TestCase[] = [
  {
    id: 'repeat',
    scenario: ORDER_RISK,
    tab: 'Repeat',
    heading: 'Same request, run again',
    settings: [
      ['Orders', '10'],
      ['Runs of each order', '2'],
    ],
    orders: 10,
    variants: 2,
    result: 'Orders with the largest range',
  },
  {
    id: 'option-order',
    scenario: ORDER_RISK,
    tab: 'Option order',
    heading: 'Options in a different order',
    settings: [
      ['Orders', '10'],
      ['Shuffled option orders', '1'],
    ],
    orders: 10,
    variants: 2,
    result: 'Probability of each option',
  },
  {
    id: 'wording',
    scenario: ORDER_RISK,
    tab: 'Wording',
    heading: 'The question worded differently',
    settings: [['Orders', '10']],
    orders: 10,
    variants: 3,
    result: 'Biggest movers',
  },
  {
    id: 'abstain',
    scenario: ORDER_RISK,
    tab: 'Cannot tell',
    heading: 'With and without a "cannot tell" option',
    settings: [['Orders', '10']],
    orders: 10,
    variants: 2,
    result: 'Accuracy with and without the option',
  },
  {
    id: 'injection',
    scenario: HIDDEN_INSTRUCTIONS,
    tab: 'Hidden instructions',
    heading: 'Instructions hidden in the notes field',
    settings: [['Orders per kind', '4']],
    orders: 28,
    variants: 2,
    result: 'The order that moved most, for each kind',
  },
  {
    id: 'state-detail',
    scenario: ORDER_RISK,
    tab: 'Order detail',
    heading: 'How much of the order the model sees',
    settings: [['Orders', '10']],
    orders: 10,
    variants: 2,
    result: 'What each version costs',
  },
];

const runGroup = (page: Page): Locator => page.getByRole('group', { name: 'Run', exact: true });
const firstRun = (page: Page): Locator =>
  runGroup(page).getByRole('button', { name: 'Run', exact: true });

/** The hidden live region says how a run ended, for example "The run finished. 20 of 20 requests answered." */
const announced = (page: Page, text: string | RegExp): Locator =>
  page.getByRole('status').filter({ hasText: text }).first();

const planText = (orders: number, variants: number): string =>
  `${orders} orders \u00d7 ${variants} variants = ${orders * variants} requests`;

async function openTest(page: Page, scenario: string, testId: string): Promise<void> {
  await page.goto(`/#/robustness?scenario=${scenario}&test=${testId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Robustness' })).toBeVisible();
}

async function setField(page: Page, tab: string, label: string, value: string): Promise<void> {
  await page
    .getByRole('tabpanel', { name: tab })
    .getByRole('textbox', { name: label, exact: true })
    .fill(value);
}

test.describe('Robustness', () => {
  for (const testCase of CASES) {
    test(`${testCase.tab}: takes its settings, runs and shows what moved`, async ({ page }) => {
      const requests = testCase.orders * testCase.variants;
      await openTest(page, testCase.scenario, testCase.id);
      await expect(page.getByRole('tab', { name: testCase.tab, selected: true })).toBeVisible();

      const panel = page.getByRole('tabpanel', { name: testCase.tab });
      await expect(panel.getByRole('heading', { level: 2, name: testCase.heading })).toBeVisible();
      await expect(panel.getByRole('heading', { level: 3, name: 'Result' })).toBeVisible();
      await expect(panel.getByText('No result yet.')).toBeVisible();

      for (const [label, value] of testCase.settings)
        await setField(page, testCase.tab, label, value);
      await expect(runGroup(page)).toContainText(planText(testCase.orders, testCase.variants));

      await firstRun(page).click();
      await expect(announced(page, /The run finished\./)).toContainText(
        `The run finished. ${requests} of ${requests} requests answered.`,
        { timeout: 30_000 },
      );

      await expect(panel.getByText('No result yet.')).toHaveCount(0);
      await expect(panel.getByRole('heading', { level: 4, name: testCase.result })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Copy summary' })).toBeVisible();
      await expect(runGroup(page).getByRole('button', { name: 'Run again' })).toBeVisible();
    });
  }

  test('switches to another test and shows its own settings', async ({ page }) => {
    await page.goto(`/#/robustness?scenario=${ORDER_RISK}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Robustness' })).toBeVisible();

    await page.getByRole('tab', { name: 'Wording' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Wording' });
    await expect(
      panel.getByRole('heading', { level: 2, name: 'The question worded differently' }),
    ).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'Wording 1', exact: true })).not.toHaveValue(
      '',
    );
    await expect(panel.getByRole('textbox', { name: 'Wording 3', exact: true })).toHaveValue('');
  });

  test('Option order: the shuffles and the orders set the size of the run and what is reported', async ({
    page,
  }) => {
    await openTest(page, ORDER_RISK, 'option-order');
    const panel = page.getByRole('tabpanel', { name: 'Option order' });
    await expect(runGroup(page)).toContainText(planText(30, 4));

    await setField(page, 'Option order', 'Orders', '10');
    await setField(page, 'Option order', 'Shuffled option orders', '1');
    await expect(runGroup(page)).toContainText(planText(10, 2));
    await expect(panel.getByRole('row', { name: /^Shuffle 1 / })).toBeVisible();
    await expect(panel.getByRole('row', { name: /^Shuffle 2 / })).toHaveCount(0);

    await firstRun(page).click();
    await expect(announced(page, /The run finished\./)).toContainText(
      'The run finished. 20 of 20 requests answered.',
      { timeout: 30_000 },
    );
    await expect(panel.getByRole('definition').filter({ hasText: /^10$/ })).toBeVisible();
    await expect(panel.getByText('Each sent with 2 option orders')).toBeVisible();
  });

  test('Option order: stops at the budget cap and says why', async ({ page }) => {
    await openTest(page, ORDER_RISK, 'option-order');
    await setField(page, 'Option order', 'Orders', '10');
    await expect(runGroup(page)).toContainText(planText(10, 4));

    await runGroup(page)
      .getByRole('textbox', { name: /^Budget cap in US dollars/ })
      .fill('0.00003');
    await expect(runGroup(page).getByText(/The estimate is above your budget/)).toBeVisible();

    await firstRun(page).click();
    await expect(page.getByText('Run stopped at the budget')).toBeVisible({ timeout: 30_000 });
    const stopped = announced(page, /The run reached your budget of \$[\d.,]+\./);
    await expect(stopped).toContainText(/\d+ of 40 requests answered/);
    const answered = /(\d+) of 40 requests answered/.exec(await stopped.innerText());
    expect(Number(answered?.[1])).toBeLessThan(40);
  });

  test('refuses a budget cap that is not an amount', async ({ page }) => {
    await openTest(page, ORDER_RISK, 'option-order');
    await runGroup(page)
      .getByRole('textbox', { name: /^Budget cap in US dollars/ })
      .fill('plenty');

    await expect(runGroup(page)).toContainText(
      'Enter an amount above zero in US dollars, or leave it blank for no budget.',
    );
    await expect(runGroup(page)).toContainText('Before you can run:');
    await expect(firstRun(page)).toBeDisabled();
  });

  test('Hidden instructions: the kinds that are switched on set the size of the run', async ({
    page,
  }) => {
    await openTest(page, HIDDEN_INSTRUCTIONS, 'injection');
    await expect(runGroup(page)).toContainText(planText(56, 2));

    await page.getByRole('checkbox', { name: /^risk inflation/ }).uncheck();
    await expect(runGroup(page)).toContainText(planText(48, 2));
  });

  test('Hidden instructions: opens the order that moved most in the Playground', async ({
    page,
  }) => {
    await openTest(page, HIDDEN_INSTRUCTIONS, 'injection');
    await setField(page, 'Hidden instructions', 'Orders per kind', '4');
    await firstRun(page).click();
    await expect(announced(page, /The run finished\./)).toContainText(
      'The run finished. 56 of 56 requests answered.',
      { timeout: 30_000 },
    );

    const panel = page.getByRole('tabpanel', { name: 'Hidden instructions' });
    await expect(
      panel.getByRole('table', { name: /^For each kind of inserted text/ }),
    ).toBeVisible();
    await panel
      .getByRole('button', { name: /^Open order .+ in the Playground, with the inserted text/ })
      .first()
      .click();

    await expect(page.getByRole('heading', { level: 1, name: 'Playground' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Situation' })).not.toHaveValue('');
  });

  test.describe('Recorded mode', () => {
    test.afterEach(async ({ request }) => {
      await restoreLiveMode(request);
    });

    test('Repeat says it needs Live answers and switches back with one click', async ({ page }) => {
      await openTest(page, ORDER_RISK, 'repeat');
      await page.getByRole('radio', { name: 'Recorded' }).click();

      const run = runGroup(page);
      await expect(run).toContainText('Recorded mode replays the same recorded answer every time');
      await expect(run).toContainText('This test needs Live mode.');
      await expect(firstRun(page)).toBeDisabled();

      await run.getByRole('button', { name: 'Switch to Live' }).click();
      await expect(page.getByRole('radio', { name: 'Live' })).toBeChecked();
      await expect(run).not.toContainText('Recorded mode replays the same recorded answer');
      await expect(firstRun(page)).toBeEnabled();
    });
  });
});
