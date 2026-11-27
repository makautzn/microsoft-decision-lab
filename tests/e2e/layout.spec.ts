import { expect, test, type Page } from '@playwright/test';
import { TABS } from './lab';

const WIDTHS = [390, 280] as const;
const HEIGHT = 800;
const FINISHED = /Run finished\. \d+ of \d+ rows, 0 failed/;

/**
 * Runs in the page and says what does not fit, or returns an empty string.
 *
 * The app shell is fixed to the window and only <main> scrolls, so the document never gets wider than the
 * window: content that is too wide makes <main> scroll sideways instead. Both are measured, and the elements
 * that reach past the edge are named so that a failure is easy to find. Text for screen readers sits in a
 * 1 px box, and anything inside a box that scrolls on purpose (a table, a code block) may be wider than the screen.
 */
const WHAT_DOES_NOT_FIT = String.raw`(() => {
  const root = document.documentElement;
  const main = document.querySelector('main');
  const problems = [];

  const page = root.scrollWidth - root.clientWidth;
  if (page > 0) problems.push('the page scrolls ' + page + ' px sideways');
  const pane = main ? main.scrollWidth - main.clientWidth : 0;
  if (pane > 1) problems.push('the main pane scrolls ' + pane + ' px sideways');

  const paneEdge = main ? main.getBoundingClientRect().left + main.clientLeft + main.clientWidth : 0;
  const scrollsOnPurpose = (element) => {
    for (let node = element.parentElement; node && node !== main && node !== document.body; node = node.parentElement) {
      if (getComputedStyle(node).overflowX !== 'visible') return true;
    }
    return false;
  };
  const name = (element) => {
    const text = element.getAttribute('aria-label') || element.textContent || '';
    return '<' + element.tagName.toLowerCase() + '> "' + text.replace(/\s+/g, ' ').trim().slice(0, 40) + '"';
  };

  const reaching = [];
  for (const element of document.body.querySelectorAll('*')) {
    if (element === main) continue;
    const box = element.getBoundingClientRect();
    if (box.width <= 1 && box.height <= 1) continue;
    const edge = main && main.contains(element) ? paneEdge : root.clientWidth;
    if (box.right <= edge + 1 || scrollsOnPurpose(element)) continue;
    reaching.push({ right: box.right, edge, name: name(element) });
  }
  reaching.sort((a, b) => b.right - a.right);
  for (const item of reaching.slice(0, 3)) {
    problems.push(item.name + ' reaches ' + Math.round(item.right) + ' px, past the edge at ' + Math.round(item.edge) + ' px');
  }
  return problems.join('; ');
})()`;

async function expectFits(page: Page, what: string): Promise<void> {
  // Lazy tab code and the first render settle before the layout is measured.
  await page.waitForTimeout(400);
  await expect
    .poll(async () => (await page.evaluate(WHAT_DOES_NOT_FIT)) as string, {
      message: `${what} must fit the screen`,
      timeout: 5_000,
    })
    .toBe('');
}

/** Resizes a page that already shows its content, as turning a device would. */
async function expectFitsAtPhoneWidths(page: Page, what: string): Promise<void> {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    await expectFits(page, `${what} at ${width} px`);
  }
}

test.describe('Layout at phone widths', () => {
  // The measurement itself needs to be able to fail, otherwise every test below proves nothing.
  test('the measurement reports a box that is wider than the screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: HEIGHT });
    await page.goto('/#/guide');
    await expect(page.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible();

    await page.evaluate(`(() => {
      const wide = document.createElement('div');
      wide.textContent = 'Too wide';
      wide.style.width = '900px';
      document.querySelector('main').append(wide);
    })()`);

    const verdict = (await page.evaluate(WHAT_DOES_NOT_FIT)) as string;
    expect(verdict).toContain('the main pane scrolls');
    expect(verdict).toContain('<div> "Too wide" reaches');
  });

  test('the measurement accepts a wide box that scrolls on its own', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: HEIGHT });
    await page.goto('/#/guide');
    await expect(page.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible();

    await page.evaluate(`(() => {
      const scroller = document.createElement('div');
      scroller.style.overflowX = 'auto';
      const wide = document.createElement('div');
      wide.textContent = 'Wide on purpose';
      wide.style.width = '900px';
      scroller.append(wide);
      document.querySelector('main').append(scroller);
    })()`);

    expect((await page.evaluate(WHAT_DOES_NOT_FIT)) as string).toBe('');
  });

  for (const width of WIDTHS) {
    for (const tab of TABS) {
      test(`${tab.name} fits at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: HEIGHT });
        await page.goto(`/${tab.hash}`);
        await expect(page.getByRole('heading', { level: 1, name: tab.name })).toBeVisible();
        await expectFits(page, `${tab.name} at ${width} px`);
      });
    }

    test(`the navigation drawer fits at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto('/#/guide');
      await expect(page.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible();

      await page.getByRole('button', { name: 'Open navigation' }).click();
      await expect(
        page.getByRole('navigation').getByRole('link', { name: 'Hybrid', exact: true }),
      ).toBeVisible();
      await expectFits(page, `the navigation drawer at ${width} px`);
    });

    test(`the connection panel fits at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto('/#/guide');
      await expect(page.getByRole('heading', { level: 1, name: 'Guide' })).toBeVisible();

      await page.getByRole('button', { name: /^Connection: / }).click();
      await expect(page.getByRole('button', { name: 'Close connection panel' })).toBeVisible();
      await expectFits(page, `the connection panel at ${width} px`);
    });
  }

  test('Evaluate results and the Policy tab fit after a run', async ({ page }) => {
    await page.goto('/#/evaluate?scenario=f1-order-risk-at-booking');
    await expect(page.getByRole('heading', { level: 1, name: 'Evaluate' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Records to run' }).fill('20');
    await page.getByRole('button', { name: 'Run on 20 records' }).click();
    await expect(page.getByText(FINISHED).first()).toBeVisible({ timeout: 30_000 });
    await expectFitsAtPhoneWidths(page, 'Evaluate with results');

    // A new address only changes the hash, so the finished run stays in the page for Policy to use.
    await page.evaluate("location.hash = '#/policy'");
    await expect(page.getByRole('heading', { level: 1, name: 'Policy' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Expected cost by threshold' })).toBeVisible();
    await expectFitsAtPhoneWidths(page, 'Policy with a run');
  });

  test('the Playground answer, request and code fit after a run', async ({ page }) => {
    await page.goto('/#/playground');
    await expect(page.getByText('Ready to run against the live service.')).toBeVisible();
    await page.getByRole('button', { name: 'Run', exact: true }).click();

    const result = page.getByRole('region', { name: 'Result', exact: true });
    await expect(result.getByRole('tabpanel', { name: 'Answer' })).toContainText(
      'Answered by your deployment',
    );
    await expectFitsAtPhoneWidths(page, 'the Playground answer');

    for (const tab of ['Request', 'Code']) {
      await result.getByRole('tab', { name: tab }).click();
      await expect(result.getByRole('tabpanel', { name: tab })).toBeVisible();
      await expectFitsAtPhoneWidths(page, `the Playground ${tab.toLowerCase()}`);
    }
  });

  test('Robustness fits after a run', async ({ page }) => {
    await page.goto('/#/robustness?scenario=f1-order-risk-at-booking&test=repeat');
    await expect(page.getByRole('heading', { level: 1, name: 'Robustness' })).toBeVisible();

    const panel = page.getByRole('tabpanel', { name: 'Repeat' });
    await panel.getByRole('textbox', { name: 'Orders', exact: true }).fill('10');
    await panel.getByRole('textbox', { name: 'Runs of each order', exact: true }).fill('2');
    await page
      .getByRole('group', { name: 'Run', exact: true })
      .getByRole('button', { name: 'Run', exact: true })
      .click();
    await expect(
      panel.getByRole('heading', { level: 4, name: 'Orders with the largest range' }),
    ).toBeVisible({ timeout: 30_000 });
    await expectFitsAtPhoneWidths(page, 'Robustness with results');
  });

  test('Pipeline fits after one order and a sample have run', async ({ page }) => {
    await page.goto('/#/pipeline');
    await expect(page.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeVisible();

    const order = page.getByRole('region', { name: 'Try one order', exact: true });
    await order.getByRole('button', { name: 'Run chain on this order' }).click();
    await expect(order.getByRole('heading', { level: 3, name: /^Order ORD-\d+$/ })).toBeVisible();

    const sample = page.getByRole('region', { name: 'Run on a sample', exact: true });
    await sample.getByRole('textbox', { name: 'Orders in the sample' }).fill('20');
    await sample.getByRole('button', { name: 'Run all stages on 20 orders' }).click();
    await expect(sample.getByRole('heading', { level: 3, name: 'Funnel' })).toBeVisible({
      timeout: 30_000,
    });
    await expectFitsAtPhoneWidths(page, 'Pipeline with results');
  });

  test('Hybrid fits after both models have answered', async ({ page }) => {
    await page.goto('/#/hybrid');
    await expect(page.getByRole('heading', { level: 1, name: 'Hybrid' })).toBeVisible();

    await page
      .getByRole('region', { name: 'What to compare', exact: true })
      .getByRole('textbox', { name: 'Orders to compare' })
      .fill('20');
    const run = page.getByRole('region', { name: 'Run', exact: true });
    await run.getByRole('button', { name: 'Run on 20 orders', exact: true }).click();
    await expect(
      run.getByRole('button', { name: 'Run the chat model on 20 orders', exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expectFitsAtPhoneWidths(page, 'Hybrid with both runs');
  });
});
