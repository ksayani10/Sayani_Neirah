import { expect, test } from '@playwright/test';
import { loginAs, resetDemo } from './helpers';

test.beforeEach(async () => {
  await resetDemo();
});

test('UI-03 SALES cannot record a payment: UI warns and the API refusal is shown; balance unchanged', async ({ page }) => {
  await loginAs(page, 'sales');
  await page.getByRole('link', { name: 'Invoices' }).click();
  const rows = page.getByTestId('invoice-list').locator('tbody tr');
  await expect(rows).toHaveCount(2); // data loaded => page hydrated
  await page.getByLabel('Status').selectOption('PARTIALLY_PAID');
  await expect(rows).toHaveCount(1); // wait for the filter to apply
  await page.getByTestId('invoice-list').getByRole('link').first().click();

  await expect(page.getByTestId('no-finance')).toBeVisible();
  await expect(page.getByTestId('outstanding')).toHaveText('164.00');

  await page.getByLabel(/Amount/).fill('10.00');
  await page.getByLabel('Reference').fill('SALES-UI');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByTestId('error')).toHaveAttribute('data-code', 'FORBIDDEN_ROLE');
  await expect(page.getByTestId('error')).toContainText('You do not have permission to do this.');

  await page.reload();
  await expect(page.getByTestId('outstanding')).toHaveText('164.00');
  await expect(page.getByTestId('payments')).not.toContainText('SALES-UI');
});

test('UI-04 demo scenarios page: concurrent conversion, price change, overpayment and permission all behave as expected', async ({ page }) => {
  await loginAs(page, 'finance');
  await page.goto('/demo');
  const keys = ['concurrent', 'price', 'payment', 'perm'];
  for (const [i, key] of keys.entries()) {
    await page.getByTestId(`run-${key}`).click();
    await expect(page.getByTestId('demo-result')).toHaveCount(i + 1); // newest result is listed first
    await expect(page.getByTestId('demo-result').first()).toContainText('As expected');
  }
  const results = await page.getByTestId('demo-result').allInnerTexts();
  expect(results.join('\n')).toContain('ALREADY_INVOICED');
  expect(results.join('\n')).toContain('Invoice total: 264.00 (unchanged)');
});
