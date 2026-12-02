import { expect, test } from './fixtures';
import type { Page, TestInfo } from '@playwright/test';
import { clearEmails, emailCode, expectNoHorizontalScroll, login, passwordFor, screen } from './helpers';

// M29 Manage Accounts in Settings (FR-038). Each width starts from freshly seeded data (seed-tablet, seed-phone).

async function openAccounts(page: Page) {
  await login(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: /Manage Accounts/ }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Manage Accounts' }) });
  await expect(dialog.getByRole('list', { name: 'Accounts' })).toBeVisible();
  return dialog;
}

const accountRow = (page: Page, name: string) => page.getByRole('list', { name: 'Accounts' }).getByRole('button', { name: new RegExp(`^${name}`) });
const popup = (page: Page, text: string) => page.getByRole('dialog').filter({ hasText: text }).last();

async function select(page: Page, name: string) {
  await page.getByPlaceholder('Search name or username').fill(name);
  await accountRow(page, name).click();
  await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
}

async function confirm(page: Page, title: string, yes: string) {
  const ask = popup(page, title);
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: yes }).click();
}

async function ok(page: Page, title: string) {
  const done = popup(page, title);
  await expect(done).toBeVisible();
  await done.getByRole('button', { name: 'OK' }).click();
}

// Signs the owner out (the saved session is dropped) and tries to log in as someone else.
async function tryLogin(page: Page, username: string, password = passwordFor(username)) {
  await page.evaluate(() => localStorage.clear());
  await page.goto('/login');
  await page.getByLabel('Username or Email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
}

test('Manage Accounts in Settings lists the tenant accounts; search and the Deleted filter work', async ({ page }, info) => {
  const dialog = await openAccounts(page);
  await expect(page.getByRole('button', { name: /Manage Accounts/ })).toBeVisible();
  await expect(accountRow(page, 'Luis Cruz')).toContainText('luis.cruz, Room 101');
  await expect(accountRow(page, 'Maria Reyes')).toContainText('Manager');
  await expect(dialog.getByRole('button', { name: /^Active \(\d+\)$/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Deleted \(\d+\)$/ })).toBeVisible();
  await screen(page, info, 'M29', 'manage-accounts');
  await expectNoHorizontalScroll(page);
  await page.getByPlaceholder('Search name or username').fill('LUIS');
  await expect(page.getByRole('list', { name: 'Accounts' }).getByRole('listitem')).toHaveCount(1);
  await page.getByPlaceholder('Search name or username').fill('Zzyzx');
  await expect(dialog.getByText('No Account Found')).toBeVisible();
  await page.getByPlaceholder('Search name or username').fill('');
  await dialog.getByRole('button', { name: /^Deleted \(/ }).click();
  await expect(accountRow(page, 'Tony Bernardo')).toContainText('Deleted');
  await expect(accountRow(page, 'Luis Cruz')).toHaveCount(0);
});

test('Delete makes an account inactive so it cannot log in; Restore brings it back', async ({ page }, info) => {
  await openAccounts(page);
  await select(page, 'Gil Morales');
  await expect(page.getByRole('dialog').getByText('Room 202')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete Permanently' })).toHaveCount(0);
  await expect(page.getByText(/This account has history/)).toBeVisible();
  await screen(page, info, 'M29', 'account');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await popup(page, 'Delete this account?').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog').getByText('Active', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await confirm(page, 'Delete this account?', 'Yes, Delete');
  await ok(page, 'Account Deleted');
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
  await tryLogin(page, 'gil.morales');
  await expect(popup(page, 'Account Inactive')).toContainText('This account is inactive. Ask the owner for help.');

  await openAccounts(page);
  await page.getByRole('button', { name: /^Deleted \(/ }).click();
  await select(page, 'Gil Morales');
  await expect(page.getByRole('dialog').getByText('No room')).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).click();
  await confirm(page, 'Restore this account?', 'Yes, Restore');
  await ok(page, 'Account Restored');
  await page.evaluate(() => localStorage.clear());
  await login(page, 'gil.morales');
});

test('Edit changes the Tenant Manager and the Status; an inactive manager is "Invalid Input"', async ({ page }) => {
  await openAccounts(page);
  await select(page, 'Luis Cruz');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Edit Account' }) });
  await edit.getByLabel('Status').selectOption('inactive');
  await edit.getByLabel('Tenant Manager').selectOption('yes');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(popup(page, 'Invalid Input')).toContainText('An inactive account cannot be the tenant manager.');
  await popup(page, 'Invalid Input').getByRole('button', { name: 'OK' }).click();
  await edit.getByLabel('Status').selectOption('active');
  await edit.getByRole('button', { name: 'Save' }).click();
  await ok(page, 'Account Updated');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByPlaceholder('Search name or username').fill('');
  await expect(accountRow(page, 'Luis Cruz')).toContainText('Manager');
  await expect(accountRow(page, 'Maria Reyes')).not.toContainText('Manager');

  // Put Maria back as the manager, then make Luis inactive with Edit.
  await select(page, 'Maria Reyes');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await edit.getByLabel('Tenant Manager').selectOption('yes');
  await edit.getByRole('button', { name: 'Save' }).click();
  await ok(page, 'Account Updated');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await select(page, 'Luis Cruz');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await edit.getByLabel('Status').selectOption('inactive');
  await edit.getByRole('button', { name: 'Save' }).click();
  await ok(page, 'Account Updated');
  await expect(page.getByRole('dialog').getByText('Deleted', { exact: true })).toBeVisible();
});

// A fresh sign-up with no room and no history, made the real way (the emailed code).
async function registerFresh(page: Page, info: TestInfo) {
  const n = info.project.name;
  const form = {
    fullName: `Gone ${n[0].toUpperCase()}${n.slice(1)}`, username: `gone.${n}`, contactNumber: `0930 555 ${{ laptop: '0001', tablet: '0002', phone: '0003' }[n] ?? '0009'}`,
    email: `gone.${n}@example.test`, password: 'gone-pass-123', confirmPassword: 'gone-pass-123',
  };
  await clearEmails(form.email);
  expect((await page.request.post('/api/account/register', { data: { step: 'send', ...form } })).status()).toBe(200);
  const made = await page.request.post('/api/account/register', { data: { step: 'verify', ...form, code: await emailCode(form.email) } });
  expect(made.status()).toBe(201);
  return form;
}

test('Delete Permanently shows only for an account with no history and removes it for good', async ({ page }, info) => {
  const fresh = await registerFresh(page, info);
  await openAccounts(page);
  await select(page, fresh.fullName);
  await expect(page.getByRole('dialog').getByText('No room')).toBeVisible();
  await page.getByRole('button', { name: 'Delete Permanently' }).click();
  await confirm(page, 'Delete this account permanently?', 'Yes, Delete Permanently');
  await ok(page, 'Account Deleted Permanently');
  await page.getByPlaceholder('Search name or username').fill(fresh.username);
  await expect(page.getByText('No Account Found')).toBeVisible();
  await page.getByRole('button', { name: /^Deleted \(/ }).click();
  await expect(page.getByText('No Account Found')).toBeVisible();
  await tryLogin(page, fresh.username, fresh.password);
  await expect(popup(page, 'Invalid Username or Password')).toBeVisible();
});
