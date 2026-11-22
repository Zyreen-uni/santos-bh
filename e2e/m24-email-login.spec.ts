import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectNoHorizontalScroll, login, passwordFor, screen } from './helpers';

// M24 Login with username or email (FR-034, QA 2026-11-20). One account per email; a taken username reads
// "That username is taken. Choose another one." (also checked in m01 and m11).

async function tryLogin(page: Page, who: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username or Email', { exact: true }).fill(who);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
}

test('the Login page asks for "Username or Email" and has "Forgot password?"', async ({ page }, info) => {
  await page.goto('/login');
  await expect(page.getByLabel('Username or Email', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M24', 'login-username-or-email');
});

test('a tenant logs in with their email, in any letter case', async ({ page }) => {
  await tryLogin(page, 'Maria.Reyes@Gmail.com', passwordFor('maria.reyes'));
  await expect(page).toHaveURL(/\/tenant$/);
});

test('an unknown email shows "Invalid Username or Password"', async ({ page }) => {
  await tryLogin(page, 'nobody.here@gmail.com', passwordFor('maria.reyes'));
  await expect(page.getByRole('dialog')).toContainText('Invalid Username or Password');
  await expect(page).toHaveURL(/\/login$/);
});

test('the owner saves Your Email in Settings, then logs in with it', async ({ page, browser }, info) => {
  const email = `brian.${info.project.name}@gmail.com`;
  await login(page, 'owner');
  await page.goto('/admin/settings');
  await page.getByRole('button', { name: /Your Email/ }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Your Email' }) });
  await dialog.getByLabel('Email', { exact: true }).fill('brian');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Invalid Input' })).toContainText('valid email');
  await page.getByRole('button', { name: 'OK' }).click();
  await dialog.getByLabel('Email', { exact: true }).fill(email);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Settings Saved' })).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: /Your Email/ })).toContainText(email);
  await screen(page, info, 'M24', 'settings-your-email');

  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  const other = await ctx.newPage();
  await tryLogin(other, email.toUpperCase(), passwordFor('owner'));
  await expect(other).toHaveURL(/\/admin$/);
  await ctx.close();
});

test('Edit Tenant refuses an email another tenant already uses', async ({ page }) => {
  await login(page, 'owner');
  await page.goto('/admin/tenants');
  await page.getByRole('button', { name: /^202 \(\d+\)$/ }).click();
  await page.getByRole('article', { name: 'Ben Salazar', exact: true }).getByRole('button', { name: 'View' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Edit Tenant' }) });
  await edit.getByLabel('Email').fill('MARIA.REYES@gmail.com');
  await edit.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Invalid Input' })).toContainText('Email has already been used');
});

test('My Profile refuses an email another tenant already uses', async ({ page }) => {
  await login(page, 'luis.cruz');
  await page.goto('/tenant/profile');
  await page.getByRole('button', { name: 'Edit Profile' }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Edit Profile' }) });
  await dialog.getByLabel('Email').fill('Maria.Reyes@Gmail.com');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Invalid Input' })).toContainText('Email has already been used');
});

test('Register refuses an email another tenant already uses', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Full Name').fill('Copy Maria');
  await page.getByLabel('Username', { exact: true }).fill('copy.maria');
  await page.getByLabel('Contact #').fill('0917 000 4444');
  await page.getByLabel('Email').fill('MARIA.REYES@gmail.com');
  await page.getByLabel('Password', { exact: true }).fill('password1');
  await page.getByLabel('Confirm Password', { exact: true }).fill('password1');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('dialog')).toContainText('Email has already been used');
});
