import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { expectNoHorizontalScroll, login, screen } from './helpers';

// M31 Clear Storage (FR-040). The sample data has 1 GCash proof in September 2026 (Maria, verified) and 5 bill photos
// in October 2026; its October proofs are still Pending, so they are not offered until the owner verifies them. Each width starts from a fresh seed.
// The tests run in order: Cancel first, then September, then October.

async function openClear(page: Page) {
  await login(page, 'owner');
  await page.goto('/admin');
  await page.getByRole('region', { name: 'Storage Used' }).getByRole('button', { name: 'Clear Storage' }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Clear Storage' }) });
  await expect(dialog.getByRole('radiogroup', { name: 'Month' })).toBeVisible();
  return dialog;
}
const popup = (page: Page, text: string) => page.getByRole('dialog').filter({ hasText: text }).last();

test('Clear Storage lists the past months with their files; Cancel on "Delete these files?" deletes nothing', async ({ page }, info) => {
  const dialog = await openClear(page);
  const months = dialog.getByRole('radio');
  await expect(months).toHaveCount(2);
  await expect(months.nth(0)).toContainText('October 2026');
  // Earlier specs in the same run may verify more October proofs, so the October count is read, not fixed.
  const FILES = /\d+ GCash proofs?, \d+ bill photos?, [\d.]+ (B|KB|MB)/;
  await expect(months.nth(0)).toContainText(FILES);
  await expect(months.nth(0)).toContainText('5 bill photos');
  await expect(months.nth(1)).toContainText('September 2026');
  await expect(months.nth(1)).toContainText(/1 GCash proof, 0 bill photos, [\d.]+ (B|KB)/);
  await expect(dialog.getByRole('button', { name: 'Delete Files' })).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M31', 'clear-storage');

  await months.nth(1).click();
  await expect(months.nth(1)).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Delete Files' }).click();
  const ask = popup(page, 'Delete these files?');
  await expect(ask).toContainText('1 GCash proof, 0 bill photos');
  await expect(ask).toContainText('Payments, receipts and bills stay.');
  await screen(page, info, 'M31', 'clear-confirm');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(months).toHaveCount(2);
});

test('deleting September removes its GCash proof file, keeps the payment and receipt, and logs it', async ({ page }, info) => {
  const dialog = await openClear(page);
  await dialog.getByRole('radio', { name: /September 2026/ }).click();
  await dialog.getByRole('button', { name: 'Delete Files' }).click();
  await popup(page, 'Delete these files?').getByRole('button', { name: 'Yes, Delete' }).click();
  const done = popup(page, 'Files Deleted');
  await expect(done).toContainText('The photos of September 2026 are deleted.');
  await expect(done).toContainText('of storage is free again.');
  await screen(page, info, 'M31', 'files-deleted');
  await done.getByRole('button', { name: 'OK' }).click();
  await expect(dialog.getByRole('radio')).toHaveCount(1);
  await expect(dialog.getByRole('radio', { name: /October 2026/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // The receipt is still there for the tenant.
  await page.evaluate(() => localStorage.clear());
  await login(page, 'maria.reyes');
  await page.goto('/tenant/payments');
  const sept = page.getByRole('region', { name: 'History' }).getByRole('row').filter({ hasText: 'September 2026' });
  await expect(sept).toContainText('Paid');
  await expect(sept).toContainText('OR-000001');
});

test('deleting October shows "Photo deleted to free up storage" on the bill photos, and History Logs names it', async ({ page }, info) => {
  const dialog = await openClear(page);
  await dialog.getByRole('radio', { name: /October 2026/ }).click();
  await dialog.getByRole('button', { name: 'Delete Files' }).click();
  await popup(page, 'Delete these files?').getByRole('button', { name: 'Yes, Delete' }).click();
  await popup(page, 'Files Deleted').getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toContainText('No old files to delete.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await page.goto('/admin/history-logs');
  await expect(page.getByText('Photo files, October').filter({ visible: true }).first()).toBeVisible();

  await page.evaluate(() => localStorage.clear());
  await login(page, 'maria.reyes');
  await page.goto('/tenant/payments');
  if (info.project.name === 'laptop') await page.getByRole('button', { name: 'View Utility Bills' }).click();
  const bills = page.getByRole('region', { name: 'October Utility Bills' });
  await expect(bills.getByText('Photo deleted to free up storage').first()).toBeVisible();
  await expect(bills).toContainText('₱1,800');
  await screen(page, info, 'M31', 'photo-deleted');
});

test('a tenant cannot clear storage', async ({ page }) => {
  await login(page, 'maria.reyes');
  const status = await page.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    const token = JSON.parse(localStorage.getItem(key)!).access_token as string;
    const res = await fetch('/api/admin/storage', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ month: '2026-10' }) });
    return res.status;
  });
  expect(status).toBe(403);
});
