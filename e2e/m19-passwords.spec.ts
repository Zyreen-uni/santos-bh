import type { Browser, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { clearEmails, emailCode, expectNoHorizontalScroll, login, passwordFor, restAsPageUser, screen } from './helpers';

// M19 Password change (FR-028, NFR-003). Flowchart pages 4 and 11, design Tenants-B, Prof-C. Since M27 the owner has
// no Reset Password: a tenant who forgot uses Forgot Password (M26) once the owner has put an email on the record.
// Each width starts from its own seed, and m19 runs after the other specs, so the changed passwords touch no other test.

async function tryLogin(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username or Email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
}

async function freshPage(browser: Browser, info: TestInfo) {
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  return { ctx, page: await ctx.newPage() };
}

test('the owner has no Reset Password; the owner adds Ben\'s email and Ben resets with Forgot Password', async ({ page, browser }, info) => {
  const newPassword = `ben-new-${info.project.name}-2026`;
  const email = `ben.salazar.${info.project.name}@example.test`;
  await login(page, 'owner');
  await page.goto('/admin/tenants');
  await page.getByRole('button', { name: /^202 \(\d+\)$/ }).click();
  const ben = page.getByRole('article', { name: 'Ben Salazar', exact: true });
  await ben.getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toContainText('ben.salazar');
  await expect(page.getByRole('dialog').getByRole('button', { name: /Reset Password|Create Login/ })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M19', 'profile-no-reset');
  await page.getByRole('button', { name: 'Close' }).click();
  await ben.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('dialog').getByLabel('Email').fill(email);
  await page.getByRole('dialog').getByRole('button', { name: 'Save Changes' }).click();
  await page.getByRole('dialog').filter({ hasText: 'Tenant Updated Successfully' }).getByRole('button', { name: 'OK' }).click();

  const tenant = await freshPage(browser, info);
  await clearEmails(email);
  await tenant.page.goto('/forgot-password');
  await tenant.page.getByLabel('Username or Email', { exact: true }).fill('ben.salazar');
  await tenant.page.getByRole('button', { name: 'Send Code' }).click();
  await tenant.page.getByLabel('Code', { exact: true }).fill(await emailCode(email));
  await tenant.page.getByLabel('New Password', { exact: true }).fill(newPassword);
  await tenant.page.getByLabel('Confirm New Password', { exact: true }).fill(newPassword);
  await tenant.page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(tenant.page.getByRole('dialog')).toContainText('Password Changed');
  await screen(tenant.page, info, 'M19', 'password-changed');
  await tenant.page.getByRole('button', { name: 'OK' }).click();
  await tryLogin(tenant.page, 'ben.salazar', passwordFor('ben.salazar'));
  await expect(tenant.page.getByRole('dialog')).toContainText('Invalid Username or Password');
  await tenant.page.getByRole('button', { name: 'OK' }).click();
  await tryLogin(tenant.page, 'ben.salazar', newPassword);
  await expect(tenant.page.getByRole('heading', { name: 'Hi, Ben' })).toBeVisible();
  await tenant.ctx.close();

  // One history row by Ben, without the password.
  const logs = (await (await restAsPageUser(page, 'GET', 'activity_logs?select=actor_name,new_data&table_name=eq.auth_password')).json()) as Record<string, unknown>[];
  expect(logs).toContainEqual({ actor_name: 'ben.salazar', new_data: { password: 'reset by email code' } });
  expect(JSON.stringify(logs)).not.toContain(newPassword);
});

test('a tenant changes their own password: a wrong current password is refused', async ({ page, browser }, info) => {
  const old = passwordFor('dan.lopez');
  const newPassword = `dan-new-${info.project.name}-2026`;
  await login(page, 'dan.lopez');
  await page.goto('/tenant/profile');
  await page.getByRole('button', { name: 'Edit Profile' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Change Password' }).click();
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
  await form.getByLabel('Current Password', { exact: true }).fill('not-my-password');
  await form.getByLabel('New Password', { exact: true }).fill(newPassword);
  await form.getByLabel('Confirm New Password', { exact: true }).fill(newPassword);
  await form.getByRole('button', { name: 'Change Password' }).click();
  const wrong = page.getByRole('dialog').filter({ hasText: 'Invalid Input' });
  await expect(wrong).toContainText('The current password is wrong. Type it again.');
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M19', 'change-password-wrong');
  await wrong.getByRole('button', { name: 'OK' }).click();

  await form.getByLabel('Current Password', { exact: true }).fill(old);
  await form.getByRole('button', { name: 'Change Password' }).click();
  const done = page.getByRole('dialog').filter({ hasText: 'Password Changed' });
  await expect(done).toContainText('Use your new password the next time you log in.');
  await done.getByRole('button', { name: 'OK' }).click();

  const dan = await freshPage(browser, info);
  await tryLogin(dan.page, 'dan.lopez', old);
  await expect(dan.page.getByRole('dialog')).toContainText('Invalid Username or Password');
  await dan.page.getByRole('button', { name: 'OK' }).click();
  await tryLogin(dan.page, 'dan.lopez', newPassword);
  await expect(dan.page).toHaveURL(/\/tenant$/);
  await dan.ctx.close();
});

test('the owner changes their own password in Settings, then changes it back', async ({ page, browser }, info) => {
  const old = passwordFor('owner');
  const temporary = `owner-temp-${info.project.name}-2026`;
  const change = async (from: string, to: string) => {
    await page.goto('/admin/settings');
    await page.getByRole('button', { name: /Change Password/ }).click();
    const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Change Password' }) });
    await form.getByLabel('Current Password', { exact: true }).fill(from);
    await form.getByLabel('New Password', { exact: true }).fill(to);
    await form.getByLabel('Confirm New Password', { exact: true }).fill(to);
    await form.getByRole('button', { name: 'Change Password' }).click();
    const done = page.getByRole('dialog').filter({ hasText: 'Password Changed' });
    await expect(done).toBeVisible();
    await done.getByRole('button', { name: 'OK' }).click();
  };
  await login(page, 'owner');
  await change(old, temporary);
  const owner = await freshPage(browser, info);
  await tryLogin(owner.page, 'owner', temporary);
  await expect(owner.page).toHaveURL(/\/admin$/);
  await owner.ctx.close();
  await change(temporary, old);
  await screen(page, info, 'M19', 'settings-change-password');
});

test('nobody can reset or create a login through the old owner API: both are gone (M27)', async ({ page }) => {
  for (const who of ['owner', 'gil.morales']) {
    await login(page, who);
    const token = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'));
      return key ? (JSON.parse(localStorage.getItem(key)!).access_token as string) : '';
    });
    const headers = { Authorization: `Bearer ${token}` };
    expect((await page.request.post('/api/admin/password', { headers, data: { tenantId: 1, password: 'try-2026-pass' } })).status()).toBe(404);
    expect((await page.request.post('/api/admin/accounts', { headers, data: { tenantId: 1, username: 'try.it', password: 'try-2026-pass' } })).status()).toBe(404);
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
  }
});
