import { expect, test } from '@playwright/test';
import { loginAs, logout, resetDemo } from './helpers';

test.beforeEach(async () => {
  await resetDemo();
});

test('UI-01 full workflow: create → send → accept → convert → pay, with live estimate, overpayment error and print', async ({ page }) => {
  // SALES creates the brief's example quote
  await loginAs(page, 'sales');
  await page.getByRole('link', { name: 'New quote' }).click();
  await expect(page.getByRole('heading', { name: 'New quote' })).toBeVisible();
  await page.getByLabel('Customer', { exact: true }).selectOption({ label: 'Acme Fictional Ltd' });
  await expect(page.getByLabel('Line 1 product').locator('option', { hasText: 'CONS-HR' })).toHaveCount(1); // products loaded
  await page.getByLabel('Line 1 product').selectOption({ label: 'CONS-HR — 100.00' });
  await page.getByLabel('Line 1 quantity').fill('2');
  await page.getByRole('button', { name: '+ Add line' }).click();
  await page.getByLabel('Line 2 product').selectOption({ label: 'SETUP — 50.00' });
  await page.getByLabel(/Quote discount/).fill('10.00');

  // Live estimate (client side) matches the documented example
  await expect(page.getByTestId('est-subtotal')).toHaveText('250.00');
  await expect(page.getByTestId('est-tax')).toHaveText('24.00');
  await expect(page.getByTestId('est-total')).toHaveText('264.00');

  // Invalid input is flagged before save
  await page.getByLabel('Line 1 quantity').fill('-1');
  await expect(page.getByTestId('estimate-error')).toBeVisible();
  await expect(page.getByText('Quantity must be a non-negative number with at most 2 decimals')).toBeVisible();
  await page.getByLabel('Line 1 quantity').fill('2');

  // Required fields are checked in the browser before any API call, with plain messages under each field
  await page.getByRole('button', { name: '+ Add line' }).click();
  await page.getByRole('button', { name: 'Create draft quote' }).click();
  await expect(page.getByTestId('error')).toContainText('Line 3: Description is required');
  await expect(page.getByTestId('error')).not.toContainText('VALIDATION_ERROR');
  await page.getByLabel('Line 3 description').fill('Temporary line');
  await expect(page.getByText('Description is required')).toHaveCount(0); // clears as soon as it is fixed
  await page.getByRole('button', { name: 'Remove line 3' }).click();

  await page.getByRole('button', { name: 'Create draft quote' }).click();
  await expect(page.getByRole('heading', { name: /Quote Q-\d+/ })).toContainText('DRAFT');
  await expect(page.getByTestId('total')).toHaveText('264.00'); // server-computed
  const quoteUrl = page.url();

  await page.getByRole('button', { name: 'Send to customer' }).click();
  await expect(page.getByRole('heading', { name: /Quote/ })).toContainText('SENT');
  await logout(page);

  // APPROVER records acceptance
  await loginAs(page, 'approver');
  await page.goto(quoteUrl);
  await page.getByRole('button', { name: 'Record acceptance' }).click();
  await expect(page.getByRole('heading', { name: /Quote/ })).toContainText('ACCEPTED');
  await expect(page.getByText(/Accepted pricing snapshot/)).toBeVisible();
  await logout(page);

  // FINANCE converts and records payments
  await loginAs(page, 'finance');
  await page.goto(quoteUrl);
  await page.getByRole('button', { name: 'Convert to invoice' }).click();
  await expect(page.getByRole('heading', { name: /Invoice INV-/ })).toBeVisible();
  await expect(page.getByTestId('total')).toHaveText('264.00');
  await expect(page.getByTestId('outstanding')).toHaveText('264.00');

  // Missing fields are caught in the browser with plain messages
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByText('Payment reference is required')).toBeVisible();
  await expect(page.getByTestId('outstanding')).toHaveText('264.00');

  await page.getByLabel(/Amount/).fill('100.00');
  await page.getByLabel('Reference').fill('UI-PAY-1');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByTestId('outstanding')).toHaveText('164.00');

  await page.getByLabel(/Amount/).fill('165.00');
  await page.getByLabel('Reference').fill('UI-PAY-2');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByTestId('error')).toHaveAttribute('data-code', 'OVERPAYMENT');
  await expect(page.getByTestId('error')).toContainText('Payment not recorded.');
  await expect(page.getByTestId('error')).toContainText('exceeds the outstanding balance of 164.00');
  await expect(page.getByTestId('outstanding')).toHaveText('164.00');

  // Printable invoice shows the same stored values
  await page.getByRole('link', { name: 'Printable invoice' }).click();
  const doc = page.getByTestId('print-invoice');
  await expect(doc.getByTestId('total')).toHaveText('264.00');
  await expect(doc.getByTestId('paid')).toHaveText('100.00');
  await expect(doc.getByTestId('outstanding')).toHaveText('164.00');
  await expect(doc).toContainText('fictional assessment rate');
  await page.screenshot({ path: '../../docs/print-sample.png', fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: '../../docs/print-sample.pdf', format: 'A4', printBackground: true });
  await page.emulateMedia({ media: 'screen' });

  // Quote history shows the conversion
  await page.goto(quoteUrl);
  await expect(page.getByTestId('history')).toContainText('Converted to invoice');
});

test('UI-02 invalid transition is refused with a reason shown in history', async ({ page }) => {
  await loginAs(page, 'finance');
  await page.goto('/quotes?');
  await page.getByPlaceholder(/Q-000003/).fill('Q-000005'); // SENT quote
  await page.getByRole('link', { name: 'Q-000005' }).click();
  await page.getByLabel(/show all actions/).check();
  await page.getByRole('button', { name: 'Convert to invoice' }).click();
  await expect(page.getByTestId('error')).toContainText('Quote is SENT; only ACCEPTED quotes can be converted to an invoice.');
  await expect(page.getByTestId('history')).toContainText('Refused: invoice');
});
