import { expect, test } from '@playwright/test';
import { TABS } from './lab';
import { E2E_DEPLOYMENT } from './stack';

test.describe('shell', () => {
  test('lists every tab and opens each one', async ({ page }) => {
    await page.goto('/');
    const navigation = page.getByRole('navigation');
    for (const tab of TABS) {
      await expect(navigation.getByRole('link', { name: tab.name, exact: true })).toBeVisible();
    }

    for (const tab of TABS) {
      await navigation.getByRole('link', { name: tab.name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${tab.hash}(\\?|$)`));
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: tab.name })).toBeVisible();
    }
  });

  test('opens on the Playground and reports the live connection from the server environment', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Playground' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Live' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Configured' })).toBeVisible();
  });

  test('keeps the connection panel open until it is closed', async ({ page }) => {
    await page.goto('/#/playground');
    await page.getByRole('button', { name: 'Configured' }).click();

    const drawer = page.getByRole('dialog', { name: 'Connection' });
    await expect(drawer).toBeVisible();
    // The panel once closed itself a moment after opening; give it time to do that again.
    await page.waitForTimeout(1200);
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel('Deployment name')).toHaveValue(E2E_DEPLOYMENT);

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  test('closes the connection panel when another tab opens', async ({ page }) => {
    await page.goto('/#/playground');
    await page.getByRole('button', { name: 'Configured' }).click();
    await expect(page.getByRole('dialog', { name: 'Connection' })).toBeVisible();

    await page.evaluate("location.hash = '#/guide'");
    await expect(page.getByRole('dialog', { name: 'Connection' })).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible();
  });

  test('Presenter mode hides the connection details', async ({ page }) => {
    await page.goto('/#/playground');
    await page.getByRole('button', { name: 'Presenter' }).click();
    await page.getByRole('button', { name: 'Configured' }).click();

    const drawer = page.getByRole('dialog', { name: 'Connection' });
    await expect(drawer).toBeVisible();
    await expect(drawer).not.toContainText(E2E_DEPLOYMENT);
    await expect(drawer).not.toContainText('127.0.0.1');
    await expect(drawer).toContainText('••••••');
  });

  test('tells the presenter when there is nothing recorded to replay', async ({ page }) => {
    await page.goto('/#/playground');
    await page.getByRole('radio', { name: 'Recorded' }).click();
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.getByText(/no recording/i).first()).toBeVisible();
    await page.getByRole('radio', { name: 'Live' }).click();
    await expect(page.getByRole('radio', { name: 'Live' })).toBeChecked();
  });
});
