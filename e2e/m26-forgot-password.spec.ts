import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clearEmails, emailCode, expectNoHorizontalScroll, login, passwordFor, restAsPageUser, screen } from './helpers';

// M26 Forgot Password with an email code (FR-036, QA 2026-11-20). Each width starts from its own seed, and the
// sample tenant maria.reyes has the email maria.reyes@gmail.com.

// The resets below change seeded passwords. Each test puts the old one back with Change Password (M19), so the
// specs that run after this one in the same width still log in.
async function changeBack(page: Page, path: string, from: string, to: string) {
  await page.goto(path);
  // A tenant finds Change Password inside Edit Profile; the owner finds it in Settings.
  if (path.startsWith('/tenant')) {
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Change Password' }).click();
  } else {
    await page.getByRole('button', { name: /Change Password/ }).click();
  }
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
  await form.getByLabel('Current Password', { exact: true }).fill(from);
  await form.getByLabel('New Password', { exact: true }).fill(to);
  await form.getByLabel('Confirm New Password', { exact: true }).fill(to);
  await form.getByRole('button', { name: 'Change Password' }).click();
  const done = page.getByRole('dialog').filter({ hasText: 'Password Changed' });
  await expect(done).toBeVisible();
  await done.getByRole('button', { name: 'OK' }).click();
}

async function tryLogin(page: Page, who: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username or Email', { exact: true }).fill(who);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
}

test('a tenant resets the password with the emailed code; the new password works and the old one does not', async ({ page }, info) => {
  const email = 'maria.reyes@gmail.com';
  const newPassword = `maria-new-${info.project.name}-2026`;
  await clearEmails(email);
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M26', 'forgot-step-1');
  await page.getByLabel('Username or Email', { exact: true }).fill('maria.reyes');
  await page.getByRole('button', { name: 'Send Code' }).click();
  await expect(page.getByText('If the account has an email, we sent a code to m***@gmail.com. It works for 10 minutes.')).toBeVisible();
  await screen(page, info, 'M26', 'forgot-step-2');

  const code = await emailCode(email);
  await page.getByLabel('Code', { exact: true }).fill(code === '000000' ? '111111' : '000000');
  await page.getByLabel('New Password', { exact: true }).fill(newPassword);
  await page.getByLabel('Confirm New Password', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByRole('dialog')).toContainText('Wrong or expired code');
  await page.getByRole('button', { name: 'OK' }).click();

  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page.getByRole('dialog')).toContainText('Password Changed');
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await tryLogin(page, 'maria.reyes', passwordFor('maria.reyes'));
  await expect(page.getByRole('dialog')).toContainText('Invalid Username or Password');
  await page.getByRole('button', { name: 'OK' }).click();
  await login(page, 'maria.reyes', newPassword);
  await changeBack(page, '/tenant/profile', newPassword, passwordFor('maria.reyes'));
});

test('an unknown username gets the same answer and no email; an account with no email is told to ask the owner', async ({ page }) => {
  await clearEmails('nobody.here@gmail.com');
  await page.goto('/forgot-password');
  await page.getByLabel('Username or Email', { exact: true }).fill('nobody.here');
  await page.getByRole('button', { name: 'Send Code' }).click();
  await expect(page.getByText('If the account has an email, we sent a code to it. It works for 10 minutes.')).toBeVisible();

  await page.goto('/forgot-password');
  await page.getByLabel('Username or Email', { exact: true }).fill('luis.cruz');
  await page.getByRole('button', { name: 'Send Code' }).click();
  await expect(page.getByRole('dialog')).toContainText('This account has no email. Ask the owner to add your email, then try again.');
});

test('Back to Login leaves Forgot Password; the owner resets by the email in Settings, logged without the password', async ({ page, browser }, info) => {
  await page.goto('/forgot-password');
  await page.getByRole('link', { name: 'Back to Login' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // The owner sets Your Email (M24), then resets the owner password by email in another browser and logs in.
  const email = `brian.reset.${info.project.name}@example.test`;
  await login(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: /Your Email/ }).click();
  await page.getByRole('dialog').getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'OK' }).click();

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  const other = await ctx.newPage();
  await clearEmails(email);
  await other.goto('/forgot-password');
  await other.getByLabel('Username or Email', { exact: true }).fill(email);
  await other.getByRole('button', { name: 'Send Code' }).click();
  await other.getByLabel('Code', { exact: true }).fill(await emailCode(email));
  const newPassword = `owner-new-${info.project.name}-2026`;
  await other.getByLabel('New Password', { exact: true }).fill(newPassword);
  await other.getByLabel('Confirm New Password', { exact: true }).fill(newPassword);
  await other.getByRole('button', { name: 'Reset Password' }).click();
  await expect(other.getByRole('dialog')).toContainText('Password Changed');
  await other.getByRole('button', { name: 'OK' }).click();
  await login(other, 'owner', newPassword);
  const logs = (await (await restAsPageUser(other, 'GET', 'activity_logs?select=actor_name,new_data&table_name=eq.auth_password')).json()) as Record<string, unknown>[];
  expect(logs).toContainEqual({ actor_name: 'owner', new_data: { password: 'reset by email code' } });
  expect(JSON.stringify(logs)).not.toContain(newPassword);
  await changeBack(other, '/admin/settings', newPassword, passwordFor('owner'));
  await ctx.close();
});
