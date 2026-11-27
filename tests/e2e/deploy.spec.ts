import { expect, test } from '@playwright/test';

test.describe('Deploy', () => {
  test('writes the deployment command for the chosen shell, fields and deployment type', async ({
    page,
  }) => {
    await page.goto('/#/deploy');
    await expect(page.getByRole('heading', { level: 1, name: 'Deploy' })).toBeVisible();

    const command = page.getByRole('group', { name: 'Deploy command' });
    await page.getByRole('textbox', { name: 'Foundry resource name' }).fill('contoso-foundry');
    await page.getByRole('textbox', { name: 'Resource group' }).fill('rg-decision');

    await page.getByRole('radio', { name: 'bash' }).click();
    await expect(command).toContainText('az cognitiveservices account deployment create \\');
    await expect(command).toContainText('--name contoso-foundry');
    await expect(command).toContainText('--resource-group rg-decision');
    await expect(command).toContainText('--sku-name GlobalStandard');

    await page.getByRole('radio', { name: 'PowerShell' }).click();
    await expect(command).toContainText('az cognitiveservices account deployment create `');

    await page.getByRole('radio', { name: 'Data Zone Standard' }).click();
    await expect(command).toContainText('--sku-name DataZoneStandard');
  });

  test('explains an error in plain words and opens it from a link', async ({ page }) => {
    await page.goto('/#/deploy');
    const rateLimited = page.getByRole('button', { name: 'Rate limited (429)' });
    await rateLimited.click();
    await expect(rateLimited).toHaveAttribute('aria-expanded', 'true');

    await page.goto('/#/deploy?topic=forbidden');
    await expect(
      page.getByRole('button', { name: 'No access to the deployment (403)' }),
    ).toHaveAttribute('aria-expanded', 'true');
  });

  test('writes the role assignment command for the chosen role', async ({ page }) => {
    await page.goto('/#/deploy');
    await page.getByRole('radio', { name: 'bash' }).click();
    await page.getByRole('textbox', { name: 'Foundry resource name' }).fill('contoso-foundry');
    await page.getByRole('textbox', { name: 'Resource group' }).fill('rg-decision');
    await page.getByRole('textbox', { name: 'Assignee' }).fill('ada@contoso.com');

    const command = page.getByRole('group', { name: 'Role assignment command' });
    await expect(command).toContainText('az role assignment create');
    await expect(command).toContainText('--assignee ada@contoso.com');
    await expect(command).toContainText('Cognitive Services User');
    await expect(command).toContainText('contoso-foundry');
  });

  test('tests the connection from the connection panel', async ({ page }) => {
    await page.goto('/#/playground');
    await page.getByRole('button', { name: 'Configured' }).click();
    const drawer = page.getByRole('dialog', { name: 'Connection' });
    await drawer.getByRole('button', { name: 'Test connection' }).click();
    await expect(drawer.getByText(/The deployment answered in \d+ ms/)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: 'Connected' })).toBeVisible();
  });
});
