import { expect, test } from './fixtures';
import { passwordFor, screen, emailCode } from './helpers';

// M23 Enter key on Login and Register (NFR-001, FR-016, FR-005): Enter moves to the next empty box, and logs in or
// registers once every required box is filled.

test('Enter in an empty Username goes to Password with no error popup', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username or Email', { exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/login$/);
});

test('the owner logs in with the keyboard only: type, Enter, type, Enter', async ({ page }, info) => {
  await page.goto('/login');
  await page.getByLabel('Username or Email', { exact: true }).focus();
  await page.keyboard.type('owner');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await page.keyboard.type(passwordFor('owner'));
  await screen(page, info, 'M23', 'login-password-box');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
});

test('a new tenant registers with the keyboard only, the emailed code too', async ({ page }, info) => {
  await page.goto('/register');
  // A new name on every run, so the test also passes when it runs again without a reseed.
  const username = `enter.${info.project.name}.${Date.now() % 100000}`;
  const steps: [string, string][] = [
    ['Full Name', 'Enter Key Tester'], ['Username', username], ['Contact #', '0917 555 0123'], ['Email', `${username}@example.test`],
    ['Password', 'enter-key-2026'], ['Confirm Password', 'enter-key-2026'],
  ];
  await page.getByLabel('Full Name', { exact: true }).focus();
  for (const [label, value] of steps) {
    await expect(page.getByLabel(label, { exact: true })).toBeFocused();
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute('enterkeyhint', label === 'Confirm Password' ? 'go' : 'next');
    if (value) await page.keyboard.type(value);
    if (label === 'Confirm Password') await screen(page, info, 'M23', 'register-last-box');
    await page.keyboard.press('Enter');
  }
  // M25: the code step. Enter in the Code box verifies.
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await expect(page.getByLabel('Code', { exact: true })).toBeFocused();
  await page.keyboard.type(await emailCode(`${username}@example.test`));
  await page.keyboard.press('Enter');
  const done = page.getByRole('dialog').filter({ hasText: 'Registration Successful' });
  await expect(done).toBeVisible();
  await done.getByRole('button', { name: 'OK' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
