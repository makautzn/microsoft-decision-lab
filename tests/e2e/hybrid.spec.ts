import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { restoreLiveMode } from './lab';
import { E2E_API_KEY, E2E_CHAT_DEPLOYMENT, E2E_CHAT_PORT, E2E_MOCK_PORT } from './stack';

const CUSTOM_PROMPT =
  'You are a careful fraud analyst. Answer only from the case. Give a confidence between 0 and 1 with each answer.';
const NO_PRICE = 'Enter prices to see cost';
const NO_CHAT_PRICE = "Enter both chat model prices above to see the chat model's cost here.";
const ORDERS_PROBLEM = 'Enter a whole number from 10 to 200.';
const LIMIT_PROBLEM = 'Enter a whole number from 16 to 32,000, or leave it blank.';
const FINISHED = /Run finished\. 20 of 20 rows, 0 failed/;
const SAVED_FILE = /^decision-lab-chat-run-logistics-orders-at-booking-\d{8}-\d{6}\.json$/;

/** The part of a chat-model request these tests read. */
interface ChatRequestBody {
  messages: { role: string; content: string }[];
  format?: { type: string };
  maxOutputTokens?: number;
}

/** The part of a saved run file these tests read. */
interface SavedRunFile {
  kind: string;
  version: number;
  label: string;
  mode: string;
  rows: unknown[];
}

const region = (page: Page, name: string): Locator =>
  page.getByRole('region', { name, exact: true });
const ordersToCompare = (page: Page): Locator =>
  region(page, 'What to compare').getByRole('textbox', { name: 'Orders to compare' });
const budgetField = (page: Page): Locator =>
  region(page, 'What to compare').getByRole('textbox', {
    name: 'Budget for the chat model run (USD, optional)',
  });
const runButton = (page: Page, name: string): Locator =>
  region(page, 'Run').getByRole('button', { name, exact: true });
const health = (page: Page): Locator =>
  region(page, 'Results').getByRole('group', { name: 'Chat model health' });
const resultsFileInput = (page: Page): Locator =>
  region(page, 'Results').locator('input[type="file"]');
const exactRequest = (prompt: Locator): Locator =>
  prompt.getByRole('region', { name: 'The exact request for the first order' });

/** The hidden live region says what just happened, for example "Saved the chat-model run as …". */
const announced = (page: Page, text: string | RegExp): Locator =>
  page.getByRole('status').filter({ hasText: text }).first();

async function openHybrid(page: Page): Promise<void> {
  await page.goto('/#/hybrid');
  await expect(page.getByRole('heading', { level: 1, name: 'Hybrid' })).toBeVisible();
}

async function openPrompt(page: Page): Promise<Locator> {
  const prompt = region(page, 'Prompt');
  const toggle = prompt.getByRole('button', { name: 'Prompt and exact request' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(prompt.getByRole('textbox', { name: 'System prompt' })).toBeVisible();
  return prompt;
}

async function setPrices(page: Page, input: string, output: string): Promise<void> {
  const compare = region(page, 'What to compare');
  await compare
    .getByRole('textbox', { name: 'Chat model input price per 1M tokens (USD)' })
    .fill(input);
  await compare
    .getByRole('textbox', { name: 'Chat model output price per 1M tokens (USD)' })
    .fill(output);
}

/** Runs Decision, then the chat model, on the first `orders` orders. Once both have answered, the button names the chat model only. */
async function runBoth(page: Page, orders: number): Promise<void> {
  await ordersToCompare(page).fill(String(orders));
  await runButton(page, `Run on ${orders} orders`).click();
  await expect(runButton(page, `Run the chat model on ${orders} orders`)).toBeVisible({
    timeout: 30_000,
  });
}

/** The bodies of the chat-model requests the page sends, filled in as they are sent. */
function watchChatRequests(page: Page): ChatRequestBody[] {
  const sent: ChatRequestBody[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/llm/respond') {
      sent.push(request.postDataJSON() as ChatRequestBody);
    }
  });
  return sent;
}

/** The writes to the saved chat connection, which these tests must not change. */
function watchConnectionWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && new URL(request.url()).pathname === '/api/llm/connection') {
      writes.push(request.method());
    }
  });
  return writes;
}

test.describe('Hybrid', () => {
  test('shows its six sections and a Run button that is ready before anything has run', async ({
    page,
  }) => {
    await openHybrid(page);
    for (const name of [
      'Chat model',
      'What to compare',
      'Prompt',
      'Run',
      'Results',
      'Escalation',
    ]) {
      await expect(region(page, name)).toBeVisible();
    }
    await expect(ordersToCompare(page)).toHaveValue('40');
    await expect(runButton(page, 'Run on 40 orders')).toBeEnabled();
    await expect(region(page, 'Results')).toContainText('No results yet.');
    await expect(region(page, 'Escalation')).toContainText(
      'Run both models above to see what a cascade would do on the same orders.',
    );
  });

  test('links to the Pipeline tab with the summary preset', async ({ page }) => {
    await openHybrid(page);
    await page.getByRole('link', { name: 'gate then summarise in the Pipeline tab' }).click();

    await expect(page).toHaveURL(/#\/pipeline\?preset=fraud-gate-llm$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Fraud gate with summary' })).toBeChecked();
  });

  test.describe('Chat model connection', () => {
    test('is read from the lab server and tests as connected', async ({ page }) => {
      await openHybrid(page);
      const chat = region(page, 'Chat model');
      await expect(chat.getByRole('definition')).toContainText(
        'Saved on the lab server, not tested yet',
      );

      const form = chat.getByRole('form', { name: 'Chat model connection' });
      await expect(form.getByRole('textbox', { name: 'Endpoint' })).toHaveValue(
        `http://127.0.0.1:${E2E_CHAT_PORT}`,
      );
      await expect(form.getByRole('textbox', { name: 'Deployment name' })).toHaveValue(
        E2E_CHAT_DEPLOYMENT,
      );
      await expect(form.getByRole('radio', { name: 'API key' })).toBeChecked();
      await expect(form.getByRole('textbox', { name: 'API key' })).toHaveValue('');
      await expect(form).toContainText('A key is set on the lab server.');

      await chat.getByRole('button', { name: 'Test connection' }).click();
      await expect(chat.getByRole('group', { name: 'Connected' })).toContainText(
        /The deployment answered in \d+ ms/,
      );
      await expect(chat.getByRole('definition')).toContainText(/^Connected/);
    });

    test('saving a key shows Connected and leaves no key error behind', async ({ page }) => {
      await openHybrid(page);
      const chat = region(page, 'Chat model');
      await chat.getByRole('textbox', { name: 'API key' }).fill(E2E_API_KEY);
      await chat.getByRole('button', { name: 'Save and test' }).click();

      await expect(chat.getByText('Saved.', { exact: true })).toBeVisible();
      await expect(chat.getByRole('group', { name: 'Connected' })).toBeVisible();
      await expect(chat.getByRole('definition')).toContainText(/^Connected/);
      await expect(chat.getByText('Enter the API key')).toHaveCount(0);
      await expect(chat.getByRole('textbox', { name: 'API key' })).toHaveValue('');
    });

    test('does not send a connection that is missing its deployment name', async ({ page }) => {
      const writes = watchConnectionWrites(page);
      await openHybrid(page);
      const chat = region(page, 'Chat model');
      await chat.getByRole('textbox', { name: 'Deployment name' }).fill('');
      await chat.getByRole('button', { name: 'Save and test' }).click();

      await expect(chat.getByText('Enter the name you gave the deployment.')).toBeVisible();
      await expect(
        chat.getByText('Enter the API key, or choose Microsoft Entra ID.'),
      ).toBeVisible();
      expect(writes).toHaveLength(0);
      await expect(chat.getByRole('definition')).toContainText('not tested yet');
    });
  });

  test.describe('What to compare', () => {
    test('takes 10 to 200 orders and says what is wrong with anything else', async ({ page }) => {
      await openHybrid(page);
      const compare = region(page, 'What to compare');
      const orders = ordersToCompare(page);
      const problem = compare.getByText(ORDERS_PROBLEM);

      await orders.fill('20');
      await expect(runButton(page, 'Run on 20 orders')).toBeVisible();
      for (const bad of ['5', '201', 'abc']) {
        await orders.fill('20');
        await expect(problem).toHaveCount(0);
        await orders.fill(bad);
        await orders.blur();
        await expect(problem).toBeVisible();
        await expect(runButton(page, 'Run on 20 orders')).toBeVisible();
      }

      await orders.fill('200');
      await expect(problem).toHaveCount(0);
      await expect(runButton(page, 'Run on 200 orders')).toBeVisible();
      await orders.fill('10');
      await expect(runButton(page, 'Run on 10 orders')).toBeVisible();
    });

    test('a budget needs both prices before the run can start', async ({ page }) => {
      await openHybrid(page);
      const run = region(page, 'Run');
      const reason =
        'A budget needs both chat model prices, so the spend can be counted. Enter them, or clear the budget.';

      await budgetField(page).fill('0.5');
      await expect(run.getByText('Before you can run:')).toBeVisible();
      await expect(run.getByText(reason)).toBeVisible();
      await expect(runButton(page, 'Run on 40 orders')).toBeDisabled();

      await budgetField(page).fill('');
      await expect(run.getByText('Before you can run:')).toHaveCount(0);
      await expect(runButton(page, 'Run on 40 orders')).toBeEnabled();

      await budgetField(page).fill('0.5');
      await expect(run.getByText(reason)).toBeVisible();
      await setPrices(page, '0.15', '0.6');
      await expect(run.getByText('Before you can run:')).toHaveCount(0);
      await expect(runButton(page, 'Run on 40 orders')).toBeEnabled();
      await expect(run).toContainText(
        /The chat model step stops starting orders once its spend reaches \$0\.5/,
      );
    });

    test('an example without a yes-or-no target has nothing to escalate', async ({ page }) => {
      await openHybrid(page);
      const example = region(page, 'What to compare').getByRole('combobox', { name: 'Example' });
      const escalation = region(page, 'Escalation');
      await expect(example.locator('option:checked')).toHaveText('Gate, then LLM summary');

      // These three score classes or flags, so none of them has one yes-or-no answer to escalate on.
      for (const title of ['Fraud typology triage', 'Tool router', 'Red-flag detection']) {
        await example.selectOption({ label: title });
        await expect(example.locator('option:checked')).toHaveText(title);
        await expect(escalation).toContainText(
          'A cascade sends the orders Decision is unsure about to the chat model, so it needs one yes-or-no target',
        );
        await expect(escalation.getByRole('group', { name: 'Thresholds' })).toHaveCount(0);
      }

      await example.selectOption({ label: 'Order risk at booking' });
      await expect(escalation).toContainText(
        'Run both models above to see what a cascade would do',
      );
      await expect(escalation).not.toContainText('nothing to escalate');
    });

    test('the Decision price comes from Evaluate', async ({ page }) => {
      await openHybrid(page);
      const compare = region(page, 'What to compare');
      await expect(compare.getByRole('term').filter({ hasText: 'Decision price' })).toBeVisible();

      await compare.getByRole('link', { name: 'Change it in Evaluate' }).click();
      await expect(page).toHaveURL(/#\/evaluate$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Evaluate' })).toBeVisible();
    });
  });

  test.describe('Prompt and exact request', () => {
    test('shows the request the lab sends and follows the prompt and the reply limit', async ({
      page,
    }) => {
      await openHybrid(page);
      const prompt = region(page, 'Prompt');
      const toggle = prompt.getByRole('button', { name: 'Prompt and exact request' });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(prompt.getByRole('textbox', { name: 'System prompt' })).toHaveCount(0);

      await openPrompt(page);
      const request = exactRequest(prompt);
      const reset = prompt.getByRole('button', { name: 'Reset to the default prompt' });
      await expect(request).toContainText('"role": "system"');
      await expect(request).toContainText('"name": "chat_model_answers"');
      await expect(request).not.toContainText('"maxOutputTokens"');
      await expect(reset).toBeDisabled();

      await prompt.getByRole('textbox', { name: 'System prompt' }).fill(CUSTOM_PROMPT);
      await expect(request).toContainText(CUSTOM_PROMPT);
      await expect(reset).toBeEnabled();

      await prompt.getByRole('textbox', { name: 'Reply length limit (tokens)' }).fill('300');
      await expect(request).toContainText('"maxOutputTokens": 300');

      await prompt.getByRole('textbox', { name: 'System prompt' }).fill('');
      await expect(request).not.toContainText('"role": "system"');

      await reset.click();
      await expect(request).toContainText('"role": "system"');
      await expect(request).not.toContainText(CUSTOM_PROMPT);
      await expect(reset).toBeDisabled();

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(prompt.getByRole('textbox', { name: 'System prompt' })).toHaveCount(0);
    });

    test('says what a reply length limit may be', async ({ page }) => {
      await openHybrid(page);
      const prompt = await openPrompt(page);
      const limit = prompt.getByRole('textbox', { name: 'Reply length limit (tokens)' });
      const problem = prompt.getByText(LIMIT_PROBLEM);
      const request = exactRequest(prompt);

      for (const bad of ['abc', '5', '40000']) {
        await limit.fill('');
        await expect(problem).toHaveCount(0);
        await limit.fill(bad);
        await limit.blur();
        await expect(problem).toBeVisible();
        await expect(request).not.toContainText('"maxOutputTokens"');
      }

      await limit.fill('1,000');
      await expect(problem).toHaveCount(0);
      await expect(request).toContainText('"maxOutputTokens": 1000');
    });

    test('sends the request it shows, once for each order', async ({ page }) => {
      const sent = watchChatRequests(page);
      await openHybrid(page);
      const prompt = await openPrompt(page);
      await prompt.getByRole('textbox', { name: 'System prompt' }).fill(CUSTOM_PROMPT);
      await prompt.getByRole('textbox', { name: 'Reply length limit (tokens)' }).fill('300');
      const request = exactRequest(prompt);
      await expect(request).toContainText('"maxOutputTokens": 300');
      const shown = JSON.parse((await request.textContent()) ?? '') as ChatRequestBody;

      await runBoth(page, 10);

      expect(sent).toHaveLength(10);
      expect(sent).toContainEqual(shown);
      for (const body of sent) {
        expect(body.messages[0]).toEqual({ role: 'system', content: CUSTOM_PROMPT });
        expect(body.maxOutputTokens).toBe(300);
        expect(body.format?.type).toBe('json_schema');
      }
    });
  });

  test.describe('Run and results', () => {
    test('runs both models on the same orders and compares them, with costs once prices are set', async ({
      page,
    }) => {
      await openHybrid(page);
      await setPrices(page, '0.15', '0.6');
      await runBoth(page, 20);

      const run = region(page, 'Run');
      await expect(run.getByRole('group', { name: 'Decision: finished' })).toContainText(FINISHED);
      const chatFinished = run.getByRole('group', { name: 'Chat model: finished' });
      await expect(chatFinished).toContainText(FINISHED);
      await expect(chatFinished).toContainText('$');
      await expect(
        announced(page, /Chat model: finished\. Run finished\. 20 of 20 rows/),
      ).toBeAttached();

      const results = region(page, 'Results');
      await expect(
        health(page)
          .getByRole('table', { name: /^How the chat model.s replies ended$/ })
          .getByRole('row', { name: 'Valid answer 20' }),
      ).toBeVisible();
      await expect(health(page)).toContainText(/\d+(\.\d)?% of 20 replies/);
      await expect(health(page)).toContainText('$');
      await expect(health(page)).not.toContainText(NO_PRICE);

      await expect(region(page, 'Runs compared')).toContainText('20 orders appear in both runs');
      const headToHead = results.getByRole('group', { name: 'Head to head' });
      await expect(headToHead).toBeVisible();
      await expect(headToHead).not.toContainText(NO_CHAT_PRICE);
      await expect(
        region(page, 'Comparison: speed and cost').getByRole('row', {
          name: /^Estimated cost per 1,000 rows/,
        }),
      ).toContainText('$');
    });

    test('without prices the run still works and says that cost needs them', async ({ page }) => {
      await openHybrid(page);
      await runBoth(page, 20);

      await expect(health(page)).toContainText(NO_PRICE);
      await expect(
        region(page, 'Results').getByRole('group', { name: 'Head to head' }),
      ).toContainText(NO_CHAT_PRICE);

      const escalation = region(page, 'Escalation');
      const cost = escalation.getByRole('table', {
        name: 'Orders sent to the chat model, cost and time of each arm',
      });
      await expect(cost.getByRole('row', { name: /^Chat model alone/ })).toContainText(NO_PRICE);
    });

    test('stops asking the chat model once the budget is spent', async ({ page }) => {
      await openHybrid(page);
      await setPrices(page, '0.15', '0.6');
      await budgetField(page).fill('0.00001');
      await ordersToCompare(page).fill('20');
      await runButton(page, 'Run on 20 orders').click();

      const run = region(page, 'Run');
      await expect(run.getByRole('group', { name: 'Decision: finished' })).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        run.getByRole('group', { name: 'Chat model: stopped at the budget' }),
      ).toBeVisible({ timeout: 30_000 });
    });
  });

  test.describe('Escalation', () => {
    const summary =
      /^The cascade sends \d+ of 20 orders \(\d+%\) to the chat model and lets Decision decide the other \d+\./;

    async function openEscalation(page: Page): Promise<Locator> {
      await openHybrid(page);
      await runBoth(page, 20);
      return region(page, 'Escalation');
    }

    test('compares what each arm decided, and what each cost', async ({ page }) => {
      await openHybrid(page);
      await setPrices(page, '0.15', '0.6');
      await runBoth(page, 20);
      const escalation = region(page, 'Escalation');

      await expect(escalation.getByRole('term').filter({ hasText: 'Target' })).toBeVisible();
      await expect(
        escalation.getByRole('definition').filter({ hasText: /positive when/ }),
      ).toBeVisible();
      await expect(escalation.getByText(summary)).toBeVisible();
      const decisions = escalation.getByRole('table', {
        name: 'What each arm decided on the orders both runs scored',
      });
      for (const arm of [/^Decision alone/, /^Chat model alone/, /^Cascade/]) {
        await expect(decisions.getByRole('row', { name: arm })).toBeVisible();
      }
      const cost = escalation.getByRole('table', {
        name: 'Orders sent to the chat model, cost and time of each arm',
      });
      await expect(cost.getByRole('row', { name: /^Chat model alone/ })).toContainText('$');
      await expect(cost.getByRole('row', { name: /^Chat model alone/ })).not.toContainText(
        NO_PRICE,
      );
    });

    test('the thresholds decide how many orders go to the chat model', async ({ page }) => {
      const escalation = await openEscalation(page);
      const noBelow = escalation.getByRole('textbox', {
        name: 'Decision decides no below',
        exact: true,
      });
      const yesFrom = escalation.getByRole('textbox', {
        name: 'Decision decides yes from',
        exact: true,
      });
      const reset = escalation.getByRole('button', { name: 'Reset thresholds' });

      await expect(noBelow).toHaveValue('30');
      await expect(yesFrom).toHaveValue('70');
      await expect(reset).toBeDisabled();
      await expect(escalation.getByText(summary)).toBeVisible();

      await yesFrom.fill('30');
      await expect(
        escalation.getByText(
          'The two thresholds are equal, so no order goes to the chat model and the cascade decides the same as Decision alone.',
        ),
      ).toBeVisible();
      await expect(
        escalation.getByText(/^The cascade sends 0 of 20 orders \(0%\) to the chat model/),
      ).toBeVisible();
      await expect(reset).toBeEnabled();
      await expect(announced(page, /The cascade sends 0 of 20 orders/)).toContainText(
        'The cascade sends 0 of 20 orders',
      );

      await reset.click();
      await expect(noBelow).toHaveValue('30');
      await expect(yesFrom).toHaveValue('70');
      await expect(reset).toBeDisabled();
      await expect(escalation.getByText(summary)).toBeVisible();
    });

    test('refuses thresholds that cross each other and keeps the last good ones', async ({
      page,
    }) => {
      const escalation = await openEscalation(page);
      const noBelow = escalation.getByRole('textbox', {
        name: 'Decision decides no below',
        exact: true,
      });
      const yesFrom = escalation.getByRole('textbox', {
        name: 'Decision decides yes from',
        exact: true,
      });
      const reset = escalation.getByRole('button', { name: 'Reset thresholds' });

      await yesFrom.fill('20');
      await yesFrom.blur();
      await expect(
        escalation.getByText('This cannot be below 30%, where Decision stops deciding no.'),
      ).toBeVisible();
      await expect(reset).toBeDisabled();
      await expect(escalation.getByText(summary)).toBeVisible();

      await noBelow.fill('80');
      await noBelow.blur();
      await expect(
        escalation.getByText('This cannot be above 70%, where Decision starts to decide yes.'),
      ).toBeVisible();
      await expect(reset).toBeDisabled();
      await expect(escalation.getByText(summary)).toBeVisible();

      // What was refused never moved the thresholds in effect.
      await expect(
        escalation.getByRole('slider', { name: 'Decision decides no below, slider' }),
      ).toHaveValue('30');
      await expect(
        escalation.getByRole('slider', { name: 'Decision decides yes from, slider' }),
      ).toHaveValue('70');
    });

    test('a slider moves its threshold from the keyboard', async ({ page }) => {
      const escalation = await openEscalation(page);
      const noBelow = escalation.getByRole('textbox', {
        name: 'Decision decides no below',
        exact: true,
      });

      await escalation.getByRole('slider', { name: 'Decision decides no below, slider' }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(noBelow).not.toHaveValue('30');
      await expect(escalation.getByRole('button', { name: 'Reset thresholds' })).toBeEnabled();
    });
  });

  test.describe('Save and import', () => {
    test('a saved chat-model run holds no key, and importing it stands in for the chat model', async ({
      page,
    }) => {
      const sent = watchChatRequests(page);
      await openHybrid(page);
      await runBoth(page, 20);
      expect(sent).toHaveLength(20);

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        region(page, 'Results')
          .getByRole('group', { name: 'Save or import a run' })
          .getByRole('button', { name: 'Save the chat-model run' })
          .click(),
      ]);
      expect(download.suggestedFilename()).toMatch(SAVED_FILE);
      await expect(
        announced(page, /Saved the chat-model run as decision-lab-chat-run-/),
      ).toBeAttached();

      const file = await download.path();
      const text = await readFile(file, 'utf8');
      const saved = JSON.parse(text) as SavedRunFile;
      expect(saved).toMatchObject({
        kind: 'decision-lab-run',
        version: 1,
        label: 'Chat model',
        mode: 'live',
      });
      expect(saved.rows).toHaveLength(20);
      for (const secret of [
        E2E_API_KEY,
        `127.0.0.1:${E2E_CHAT_PORT}`,
        `127.0.0.1:${E2E_MOCK_PORT}`,
      ]) {
        expect(text).not.toContain(secret);
      }

      // A fresh page has no runs, so the file is all it has of the chat model.
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'Hybrid' })).toBeVisible();
      await ordersToCompare(page).fill('20');
      const results = region(page, 'Results');
      await expect(results.getByText(/^No results yet\./)).toBeVisible();

      await resultsFileInput(page).setInputFiles(file);
      await expect(
        results.getByText(/Imported the chat-model run .Chat model. \(Live, 20 rows, /),
      ).toBeVisible();
      const run = region(page, 'Run');
      await expect(
        run.getByRole('combobox', { name: 'Chat model answers' }).locator('option:checked'),
      ).toContainText('Use the run');

      await runButton(page, 'Run Decision on 20 orders').click();
      await expect(
        health(page)
          .getByRole('table', { name: /^How the chat model.s replies ended$/ })
          .getByRole('row', { name: 'Valid answer 20' }),
      ).toBeVisible({ timeout: 30_000 });
      expect(sent).toHaveLength(20);
    });

    test('refuses a file that is not a saved run, and says why', async ({ page }) => {
      await openHybrid(page);
      const results = region(page, 'Results');

      await resultsFileInput(page).setInputFiles({
        name: 'notes.json',
        mimeType: 'application/json',
        buffer: Buffer.from('not json'),
      });
      await expect(results.getByText('The run could not be imported')).toBeVisible();
      await expect(results.getByText('That file is not valid JSON.')).toBeVisible();

      await resultsFileInput(page).setInputFiles({
        name: 'other.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{"hello":1}'),
      });
      await expect(results.getByText(/That file is not a Decision Lab run/)).toBeVisible();
      await expect(results.getByText('That file is not valid JSON.')).toHaveCount(0);
    });
  });

  test.describe('Recorded mode', () => {
    test.afterEach(async ({ request }) => {
      await restoreLiveMode(request);
    });

    test('says the chat model needs Live mode, and switching back brings the form back', async ({
      page,
    }) => {
      await openHybrid(page);
      await page.getByRole('radio', { name: 'Recorded' }).click();

      const chat = region(page, 'Chat model');
      await expect(chat.getByText('The chat model needs Live mode')).toBeVisible();
      await expect(chat.getByRole('button', { name: 'Import a chat-model run' })).toBeVisible();
      await expect(chat.getByRole('form', { name: 'Chat model connection' })).toHaveCount(0);

      const run = region(page, 'Run');
      await expect(run.getByText('Before you can run:')).toBeVisible();
      await expect(
        run.getByText(
          'Recorded mode replays Decision answers only. Switch to Live to use the chat model, or import a saved chat-model run.',
        ),
      ).toBeVisible();
      await expect(runButton(page, 'Run Decision on 40 orders')).toBeDisabled();

      await chat.getByRole('button', { name: 'Switch to Live' }).click();
      await expect(page.getByRole('radio', { name: 'Live' })).toBeChecked();
      await expect(chat.getByRole('form', { name: 'Chat model connection' })).toBeVisible();
      await expect(runButton(page, 'Run on 40 orders')).toBeEnabled();
    });
  });
});
