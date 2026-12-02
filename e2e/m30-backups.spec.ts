import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { dumpTables } from '../lib/backup';
import { expectNoHorizontalScroll, login, screen } from './helpers';

// M30 Backups in Settings (FR-039, NFR-005). The backup job saves to BACKUP_DIR on this computer (npm run seed sets
// .backups-local); here the tests write the files with the real backup code, as the 2 AM job does.

function envLocal() {
  const text = readFileSync('.env.local', 'utf8');
  return Object.fromEntries(text.split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
}
const env = envLocal();
const FOLDER = `${env.BACKUP_DIR}/backups`;
const dayPH = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const today = dayPH(new Date());
const yesterday = dayPH(new Date(Date.now() - 86_400_000));
const label = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

async function writeBackups(change?: (dump: Record<string, unknown[]>) => void) {
  rmSync(FOLDER, { recursive: true, force: true });
  mkdirSync(FOLDER, { recursive: true });
  const service = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { dump, error } = await dumpTables(service);
  if (error || !dump) throw new Error(`backup: ${error}`);
  writeFileSync(`${FOLDER}/santos-bh-${today}.json`, JSON.stringify(dump));
  const older = structuredClone(dump);
  change?.(older);
  writeFileSync(`${FOLDER}/santos-bh-${yesterday}.json`, JSON.stringify(older));
}

async function openBackups(page: Page) {
  await login(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: /^Backups/ }).click();
  return page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Backups' }) });
}

test.afterAll(() => rmSync(FOLDER, { recursive: true, force: true }));

test('Settings > Backups lists the daily backups newest first, and Check says every table is there and matches', async ({ page }, info) => {
  await writeBackups();
  const dialog = await openBackups(page);
  const items = dialog.getByRole('list', { name: 'Backups' }).getByRole('listitem');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText(label(today));
  await expect(items.nth(1)).toContainText(label(yesterday));
  await expect(items.nth(0)).toContainText(/Saved \d{1,2}:\d{2} [AP]M, \d+ KB/);
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M30', 'backups');

  await dialog.getByRole('button', { name: `Check the backup of ${label(today)}` }).click();
  const check = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: `Backup Check, ${label(today)}` }) });
  await expect(check.getByRole('status')).toContainText('Backup OK.');
  await expect(check.getByRole('status')).toContainText('tables are in the backup');
  await expect(check.getByRole('status')).toContainText('every row count matches the system now');
  const rows = check.getByRole('table').getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(rows).toHaveCount(17);
  await expect(rows.filter({ hasText: 'Tenants' })).toContainText('Same');
  await expect(check.getByText('Changed', { exact: true })).toHaveCount(0);
  await screen(page, info, 'M30', 'backup-check');
  await check.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByRole('list', { name: 'Backups' })).toBeVisible();
});

test('Check marks a table that changed since the backup, and says how many changed', async ({ page }) => {
  await writeBackups((older) => { older.announcements = older.announcements.slice(1); });
  const dialog = await openBackups(page);
  await dialog.getByRole('button', { name: `Check the backup of ${label(yesterday)}` }).click();
  const check = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: `Backup Check, ${label(yesterday)}` }) });
  await expect(check.getByRole('status')).toContainText('Backup OK.');
  await expect(check.getByRole('status')).toContainText('1 table has changed since the backup was made.');
  await expect(check.getByRole('table').getByRole('row').filter({ hasText: 'Announcements' })).toContainText('Changed');
});

test('Download saves the backup file as it was made', async ({ page }) => {
  await writeBackups();
  const dialog = await openBackups(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: `Download the backup of ${label(today)}` }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`santos-bh-${today}.json`);
  const text = readFileSync(await download.path(), 'utf8');
  expect(text).toBe(readFileSync(`${FOLDER}/santos-bh-${today}.json`, 'utf8'));
  expect(Object.keys(JSON.parse(text))).toContain('tenants');
});

test('with no backups yet the popup says when the first one is made', async ({ page }) => {
  rmSync(FOLDER, { recursive: true, force: true });
  const dialog = await openBackups(page);
  await expect(dialog).toContainText('No backups yet. The first one is made at 2 AM.');
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog).toBeHidden();
});

test('a tenant cannot list or download the backups', async ({ page }) => {
  await login(page, 'maria.reyes');
  const status = await page.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    const token = JSON.parse(localStorage.getItem(key)!).access_token as string;
    const res = await fetch('/api/admin/backups', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action: 'list' }) });
    return res.status;
  });
  expect(status).toBe(403);
});
