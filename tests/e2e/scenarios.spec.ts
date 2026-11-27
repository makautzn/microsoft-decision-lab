import { expect, test } from '@playwright/test';

test.describe('Scenarios', () => {
  test('lists the logistics-fraud track and the warm-up track', async ({ page }) => {
    await page.goto('/#/scenarios');
    await expect(page.getByRole('heading', { level: 1, name: 'Scenarios' })).toBeVisible();

    const list = page.getByRole('navigation', { name: 'Scenario list' });
    await expect(page.getByRole('radio', { name: 'Logistics fraud (10)' })).toBeChecked();
    await expect(list.getByRole('link', { name: 'Order risk at booking' })).toBeVisible();
    await expect(list.getByRole('link', { name: 'Instructions hidden in notes' })).toBeVisible();

    await page.getByRole('radio', { name: 'Warm-up (4)' }).click();
    await expect(list.getByRole('link', { name: 'Support ticket routing' })).toBeVisible();
    await expect(list.getByRole('link', { name: 'Order risk at booking' })).toHaveCount(0);
  });

  test('opens a scenario in the Playground with its questions', async ({ page }) => {
    await page.goto('/#/scenarios');
    await page
      .getByRole('navigation', { name: 'Scenario list' })
      .getByRole('link', { name: 'Damage claim triage' })
      .click();

    const article = page.getByRole('article', { name: 'Damage claim triage' });
    await expect(article).toBeVisible();
    await expect(article.getByRole('region', { name: 'What it asks' })).toContainText('claim_lane');
    await article.getByRole('button', { name: 'Open in Playground' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Playground' })).toBeVisible();
    const questions = page.getByRole('region', { name: /^Questions \(3\)$/ });
    await expect(questions).toContainText('evidence_strength');
    await expect(questions).toContainText('claim_lane');
  });

  test('sends a scenario to Evaluate with its labelled dataset', async ({ page }) => {
    await page.goto('/#/scenarios?scenario=f3-address-change-guard');
    const article = page.getByRole('article', { name: 'Address change guard' });
    await expect(article).toBeVisible();
    await article.getByRole('button', { name: /^Evaluate on / }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Evaluate' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Address change requests/ })).toBeChecked();
  });
});
