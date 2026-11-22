import { expect, test } from './fixtures';
import { clearEmails, emailCode, expectNoHorizontalScroll, login, screen } from './helpers';

// M25 Register with an email code (FR-035, QA 2026-11-20). The code is read from the local mail catcher.
// Each width starts from its own seed; names carry the width and the time, so a rerun without a reseed passes too.

const stamp = (w: string) => `${w}.${Date.now() % 100000}`;

async function fillRegister(page: import('@playwright/test').Page, f: { name: string; username: string; contact: string; email: string; password?: string }) {
  await page.goto('/register');
  await page.getByLabel('Full Name').fill(f.name);
  await page.getByLabel('Username', { exact: true }).fill(f.username);
  await page.getByLabel('Contact #').fill(f.contact);
  await page.getByLabel('Email').fill(f.email);
  await page.getByLabel('Password', { exact: true }).fill(f.password ?? 'welcome-2026');
  await page.getByLabel('Confirm Password', { exact: true }).fill(f.password ?? 'welcome-2026');
  await page.getByRole('button', { name: 'Register' }).click();
}

test('a new tenant gets an emailed code; a wrong code is refused, the right one makes the account', async ({ page }, info) => {
  const username = `otp.${stamp(info.project.name)}`;
  const email = `${username}@example.test`;
  await clearEmails(email);
  await fillRegister(page, { name: 'Otto Pascual', username, contact: '0917 321 0001', email });
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await expect(page.getByText(/We sent a 6-digit code to o\*\*\*@example.test/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Resend code \(\d+s\)/ })).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M25', 'verify-your-email');

  const code = await emailCode(email);
  await page.getByLabel('Code', { exact: true }).fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('dialog')).toContainText('Wrong or expired code');
  await page.getByRole('button', { name: 'OK' }).click();

  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('dialog')).toContainText('Registration Successful');
  await screen(page, info, 'M25', 'registration-successful');
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, username, 'welcome-2026');
  await expect(page.getByRole('heading', { name: 'Hi, Otto' })).toBeVisible();
});

test('Back keeps the form; capital letters, an empty email and a taken username are refused', async ({ page }, info) => {
  const username = `back.${stamp(info.project.name)}`;
  const email = `${username}@example.test`;
  await fillRegister(page, { name: 'Bea Santos', username, contact: '0917 321 0002', email });
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Create your tenant account' })).toBeVisible();
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue(username);
  await expect(page.getByLabel('Email')).toHaveValue(email);

  await page.getByLabel('Username', { exact: true }).fill('Bea.Santos');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('dialog')).toContainText('Username must use small letters only.');
  await page.getByRole('button', { name: 'OK' }).click();

  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Email').fill('');
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('dialog')).toContainText('Please fill in every box');
  await page.getByRole('button', { name: 'OK' }).click();

  await page.getByLabel('Username', { exact: true }).fill('maria.reyes');
  await page.getByLabel('Email').fill(`other.${email}`);
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByRole('dialog')).toContainText('That username is taken. Choose another one.');
  await screen(page, info, 'M25', 'username-taken');
});

test('Resend code waits 60 seconds, then sends a new code and the old one stops working', async ({ page }, info) => {
  test.setTimeout(120_000);
  const username = `resend.${stamp(info.project.name)}`;
  const email = `${username}@example.test`;
  await clearEmails(email);
  await fillRegister(page, { name: 'Rey Lopez', username, contact: '0917 321 0003', email });
  const first = await emailCode(email);
  const resend = page.getByRole('button', { name: /^Resend code/ });
  await expect(resend).toBeDisabled();
  await expect(resend).toHaveText('Resend code', { timeout: 65_000 });
  await expect(resend).toBeEnabled();
  await clearEmails(email);
  await resend.click();
  const second = await emailCode(email);
  await expect(resend).toBeDisabled();
  // The first code is used up when the second is sent (even in the 1-in-a-million case that the digits match,
  // the server checks the newest code, so this then fails loudly rather than passing by luck).
  expect(second).not.toBe(first);
  await page.getByLabel('Code', { exact: true }).fill(first);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('dialog')).toContainText(/Wrong or expired code|Send a new code/);
  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByLabel('Code', { exact: true }).fill(second);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('dialog')).toContainText('Registration Successful');
});
