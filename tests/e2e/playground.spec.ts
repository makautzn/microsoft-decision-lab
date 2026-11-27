import { expect, test, type Page } from '@playwright/test';
import { E2E_DEPLOYMENT } from './stack';

// The percentage and "chance true" are separate elements, so there is no space between them in the page text.
const CHANCE_TRUE = /\d+(\.\d+)?%\s*chance true/;
const runButton = (page: Page) => page.getByRole('button', { name: 'Run', exact: true });
const resultPanel = (page: Page) => page.getByRole('region', { name: 'Result' });

async function runAndWait(page: Page): Promise<void> {
  await runButton(page).click();
  await expect(resultPanel(page).getByRole('tabpanel', { name: 'Answer' })).toContainText(
    'Answered by your deployment',
  );
}

test.describe('Playground', () => {
  test('answers every question of the starter against the connected service', async ({ page }) => {
    await page.goto('/#/playground');
    await expect(page.getByText('Ready to run against the live service.')).toBeVisible();

    await runAndWait(page);
    const answer = resultPanel(page).getByRole('tabpanel', { name: 'Answer' });
    await expect(answer.getByRole('heading', { level: 3 }).first()).toBeVisible();
    await expect(answer).toContainText(CHANCE_TRUE);
    await expect(answer).toContainText(E2E_DEPLOYMENT);
    await expect(answer).toContainText('Latency');
    await expect(answer).toContainText(/Cost of this call: \$0\.\d+/);
  });

  test('shows the request that was sent and the same call as code', async ({ page }) => {
    await page.goto('/#/playground');
    await runAndWait(page);

    await resultPanel(page).getByRole('tab', { name: 'Request' }).click();
    const request = resultPanel(page).getByRole('tabpanel', { name: 'Request' });
    await expect(request).toContainText('"model"');
    await expect(request).toContainText(E2E_DEPLOYMENT);
    await expect(request).toContainText('"questions"');

    await resultPanel(page).getByRole('tab', { name: 'Code' }).click();
    const code = resultPanel(page).getByRole('tabpanel', { name: 'Code' });
    await expect(code.getByRole('tab', { name: 'Python' })).toBeVisible();
    await expect(code).toContainText('/providers/microsoft/v1/systemone');
    await code.getByRole('tab', { name: 'Python' }).click();
    await expect(resultPanel(page)).toContainText('import');
  });

  test('changes the answer when the situation changes', async ({ page }) => {
    await page.goto('/#/playground');
    await runAndWait(page);
    const answer = resultPanel(page).getByRole('tabpanel', { name: 'Answer' });
    const before = await answer.getByText(CHANCE_TRUE).first().innerText();

    const situation = page.getByRole('textbox', { name: 'Situation' });
    await situation.fill(
      `${await situation.inputValue()}\nThe consignee asked to redirect the parcel.`,
    );
    await runButton(page).click();
    await expect(answer.getByText(CHANCE_TRUE).first()).not.toHaveText(before);
  });

  test('adds a score question and answers it', async ({ page }) => {
    await page.goto('/#/scenarios?scenario=f1-order-risk-at-booking');
    await page
      .getByRole('link', { name: /Playground/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Playground' })).toBeVisible();

    const questions = page.getByRole('region', { name: /^Questions \(\d+\)$/ });
    const countBefore = await questions
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { level: 3 }) })
      .count();
    await page.getByRole('button', { name: 'Add a score question' }).click();
    await expect(
      questions.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) }),
    ).toHaveCount(countBefore + 1);

    await runAndWait(page);
    await expect(resultPanel(page).getByRole('tabpanel', { name: 'Answer' })).toContainText(
      /score|out of/i,
    );
  });

  test('moves the threshold and rereads the yes/no answer', async ({ page }) => {
    await page.goto('/#/playground');
    await runAndWait(page);
    const answer = resultPanel(page).getByRole('tabpanel', { name: 'Answer' });
    const slider = answer.getByRole('slider', { name: 'Threshold' }).first();

    await slider.fill('1');
    await expect(answer.getByText(/At a 1% threshold this reads as true\./).first()).toBeVisible();
    await slider.fill('99');
    await expect(
      answer.getByText(/At a 99% threshold this reads as false\./).first(),
    ).toBeVisible();
  });
});
