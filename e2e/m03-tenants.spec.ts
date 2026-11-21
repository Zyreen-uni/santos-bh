import { expect, shiftClock, test, TODAY } from './fixtures';
import type { Browser, Locator, Page, TestInfo } from '@playwright/test';
import { expectNoHorizontalScroll, login, restAsPageUser, screen, verifyEmailCode } from './helpers';

// M3 Manage Tenants and Tenant Manager (FR-004, FR-005, FR-006, FR-023), M27 Add Tenant from registered accounts
// (FR-037). Flowchart page 4, design Tenants-B. Each test registers its own tenants (M25, with the emailed code),
// adds them to Room 203 and marks them inactive at the end. The manager test gives the role back to Maria.

const tag = (info: TestInfo) => `${info.project.name}${Date.now() % 100000}`;

async function openTenants(page: Page) {
  await login(page, 'owner');
  await page.goto('/admin/tenants');
  await expect(page.getByRole('heading', { name: 'Tenants', level: 1 })).toBeVisible();
}

const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });

// Picks the option whose text starts with the prefix, such as '203 (' or 'Maria Reyes,'.
async function selectStarting(select: Locator, prefix: string) {
  // allTextContents() does not wait: on a busy machine the popup could still be opening and give no options.
  await expect(select.locator('option').first()).toBeAttached();
  const options = await select.locator('option').allTextContents();
  const label = options.find((o) => o.startsWith(prefix));
  expect(label, `an option starting with "${prefix}" in: ${options.join(' | ')}`).toBeTruthy();
  await select.selectOption({ label: label! });
}

// A new tenant registers in a second window (M25: the emailed code). Names, numbers and emails are new on every run:
// no two active tenants may share them (M27).
let serial = 0;
async function registerTenant(browser: Browser, info: TestInfo, name: string, username: string, password: string) {
  serial += 1;
  const contact = `0956 ${String(Date.now() % 1000).padStart(3, '0')} ${String(serial).padStart(2, '0')}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`;
  const tenant = await asTenant(browser, info);
  await tenant.page.goto('/register');
  await tenant.page.getByLabel('Full Name').fill(name);
  await tenant.page.getByLabel('Username', { exact: true }).fill(username);
  await tenant.page.getByLabel('Contact #').fill(contact);
  await tenant.page.getByLabel('Email').fill(`${username}@example.test`);
  await tenant.page.getByLabel('Password', { exact: true }).fill(password);
  await tenant.page.getByLabel('Confirm Password', { exact: true }).fill(password);
  await tenant.page.getByRole('button', { name: 'Register' }).click();
  await verifyEmailCode(tenant.page, `${username}@example.test`);
  await tenant.ctx.close();
  return contact;
}

// The owner picks the registered tenant in Add Tenant and gives them a room.
async function addTenant(page: Page, name: string, room = '203') {
  await page.reload(); // the tenant registered in another window
  await page.getByRole('button', { name: '+ Add Tenant' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Add Tenant' })).toBeVisible();
  await selectStarting(dialog.getByLabel('Registered Tenant'), `${name} (`);
  await selectStarting(dialog.getByLabel('Room'), `${room} (`);
  await dialog.getByLabel('Date Started').fill('2026-10-19');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Tenant Added Successfully' })).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
}

async function showRoom(page: Page, room: string) {
  await page.getByRole('button', { name: new RegExp(`^${room} \\(\\d+\\)$`) }).click();
}

async function markInactive(page: Page, name: string) {
  await card(page, name).getByRole('button', { name: 'Mark Inactive' }).click();
  await expect(page.getByRole('dialog')).toContainText('Mark this tenant inactive?');
  await page.getByRole('dialog').getByRole('button', { name: 'Mark Inactive' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Tenant Marked Inactive' })).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
}

// A second browser window for the tenant, so the owner stays signed in.
async function asTenant(browser: Browser, info: TestInfo) {
  const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  const page = await ctx.newPage();
  await shiftClock(page, TODAY);
  return { ctx, page };
}

test('tenants are grouped by room with the counts from the seed', async ({ page }, info) => {
  await openTenants(page);
  for (const chip of ['101 (7)', '102 (6)', '201 (8)', '202 (6)', '203 (0)']) {
    await expect(page.getByRole('button', { name: chip, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /^Inactive \(\d+\)$/ })).toBeVisible();
  await showRoom(page, '102');
  await expect(page.getByRole('heading', { name: 'Room 102, Building 1' })).toBeVisible();
  for (const name of ['Maria Reyes', 'Carla Diaz', 'Rina Flores', 'Kim Bautista', 'Lea Mendoza', 'Tess Garcia']) {
    await expect(card(page, name)).toBeVisible();
  }
  if (info.project.name === 'laptop') {
    await expect(card(page, 'Maria Reyes')).toContainText('Manager');
    await expect(card(page, 'Maria Reyes')).toContainText('Since Jun 1, 2026, ₱1,500 / month');
  } else {
    await expect(page.getByText('Tenant Manager:')).toContainText('Maria Reyes');
    await expect(card(page, 'Maria Reyes')).toContainText('Since Jun 1, 2026');
  }
  await expectNoHorizontalScroll(page);
  await screen(page, info, 'M3', 'tenants');
});

test('view a tenant profile with the rental history', async ({ page }, info) => {
  await openTenants(page);
  await showRoom(page, '102');
  await card(page, 'Maria Reyes').getByRole('button', { name: 'View' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Maria Reyes' })).toBeVisible();
  await expect(dialog).toContainText('Tenant Manager');
  for (const text of ['maria.reyes', '0917 123 4567', 'maria.reyes@gmail.com', '102, Building 1', '₱1,500', 'Jun 1, 2026']) {
    await expect(dialog).toContainText(text);
  }
  const history = dialog.getByRole('listitem');
  await expect(history.nth(0)).toContainText('Room 102, Building 1');
  await expect(history.nth(0)).toContainText('Jun 1, 2026 to now');
  await expect(history.nth(1)).toContainText('Room 203, Building 2');
  await expect(history.nth(1)).toContainText('Jan 6, 2026 to May 31, 2026');
  await screen(page, info, 'M3', 'profile');
});

test('search finds a tenant, or says "No Tenant Found"', async ({ page }) => {
  await openTenants(page);
  await page.getByLabel('Search tenant name').fill('carla');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Carla Diaz' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Search tenant name').fill('Zzyzx');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('dialog')).toContainText('No Tenant Found');
  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByLabel('Search tenant name').fill('Reyes');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('heading', { name: 'Search: Reyes' })).toBeVisible();
  await expect(card(page, 'Maria Reyes')).toBeVisible();
  await expect(card(page, 'Ramon Reyes')).toBeVisible();
});

test('add a registered tenant to a room, edit and move rooms, then mark inactive', async ({ page, browser }, info) => {
  const name = `Paolo ${tag(info)}`;
  const username = `paolo.${tag(info)}`;
  await registerTenant(browser, info, name, username, 'paolo-pass-2026');
  await openTenants(page);
  await page.getByRole('button', { name: '+ Add Tenant' }).click();
  // Wait for the list: read too early, it is empty and "201 is not offered" would pass without checking anything.
  await expect(page.getByRole('dialog').getByLabel('Room').locator('option').first()).toBeAttached();
  const options = await page.getByRole('dialog').getByLabel('Room').locator('option').allTextContents();
  expect(options).not.toContain('201 (0 slots left)');
  expect(options.some((o) => o.startsWith('201'))).toBe(false); // full room is not offered
  await screen(page, info, 'M3', 'add-tenant');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await addTenant(page, name);
  await showRoom(page, '203');
  await expect(card(page, name)).toBeVisible();

  await card(page, name).getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog');
  await expect(edit.getByRole('heading', { name: 'Edit Tenant' })).toBeVisible();
  await edit.getByLabel('Contact #').fill('0956 000 1111');
  await edit.getByLabel('Email').fill('paolo@gmail.com');
  await edit.getByLabel('Room').selectOption({ label: '102 (2 slots left)' });
  await edit.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Tenant Updated Successfully' })).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await showRoom(page, '102');
  await expect(page.getByRole('button', { name: '102 (7)', exact: true })).toBeVisible();
  await card(page, name).getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toContainText('0956 000 1111');
  await expect(page.getByRole('dialog').getByRole('listitem').nth(0)).toContainText('Room 102, Building 1');
  await expect(page.getByRole('dialog').getByRole('listitem').nth(1)).toContainText('Room 203, Building 2');
  await page.getByRole('button', { name: 'Close' }).click();

  // M27: the owner has no login tools; the tenant's own account now has a room.
  await card(page, name).getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toContainText(username);
  await expect(page.getByRole('dialog').getByRole('button', { name: /Create Login|Reset Password/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();
  const tenant = await asTenant(browser, info);
  await login(tenant.page, username, 'paolo-pass-2026');
  await expect(tenant.page.getByRole('heading', { name: 'Hi, Paolo' })).toBeVisible();
  // The registered account and the room are one record: the tenant sees its own two stays.
  const stays = await restAsPageUser(tenant.page, 'GET', 'room_assignments?select=date_ended');
  expect(((await stays.json()) as unknown[]).length).toBe(2);
  await tenant.ctx.close();
  await page.getByLabel('Search tenant name').fill(name);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name })).toBeVisible(); // one match opens the profile
  await expect(page.getByRole('dialog')).toContainText(username);
  await page.getByRole('button', { name: 'Close' }).click();

  await markInactive(page, name);
  await expect(page.getByRole('button', { name: '102 (6)', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Inactive \(\d+\)$/ }).click();
  await expect(card(page, name)).toContainText('Inactive');
  await expect(card(page, name).getByRole('button', { name: 'Edit' })).toHaveCount(0);
});

test('"Invalid Input" when the Add Tenant date is empty, and OK goes back; only registered tenants with no room are listed', async ({ page, browser }, info) => {
  const name = `Nora ${tag(info)}`;
  await registerTenant(browser, info, name, `nora.${tag(info)}`, 'nora-pass-2026');
  await openTenants(page);
  await page.getByRole('button', { name: '+ Add Tenant' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Registered Tenant').locator('option').first()).toBeAttached();
  const people = await dialog.getByLabel('Registered Tenant').locator('option').allTextContents();
  expect(people.some((o) => o.startsWith(`${name} (`))).toBe(true);
  expect(people.some((o) => o.startsWith('Maria Reyes'))).toBe(false); // has a room
  expect(people.some((o) => o.startsWith('Fe '))).toBe(false); // a record with no login
  await selectStarting(dialog.getByLabel('Registered Tenant'), `${name} (`);
  await dialog.getByLabel('Date Started').fill('');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const invalid = page.getByRole('dialog').filter({ hasText: 'Invalid Input' });
  await expect(invalid).toContainText('Please choose a room and the date started.');
  await screen(page, info, 'M3', 'invalid-input');
  await invalid.getByRole('button', { name: 'OK' }).click();
  await expect(dialog.getByLabel('Registered Tenant')).toHaveValue(/\d+/);
});

test('the database refuses a 9th tenant in a full room', async ({ page, browser }, info) => {
  const name = `Ninth ${tag(info)}`;
  await registerTenant(browser, info, name, `ninth.${tag(info)}`, 'ninth-pass-2026');
  await openTenants(page);
  const rows = (await (await restAsPageUser(page, 'GET', `tenants?select=tenant_id&full_name=eq.${encodeURIComponent(name)}`)).json()) as { tenant_id: number }[];
  expect(rows).toHaveLength(1);
  const ninth = rows[0];
  const res = await restAsPageUser(page, 'POST', 'rpc/assign_registered_tenant', {
    p_tenant_id: ninth.tenant_id, p_room_id: await roomId(page, '201'), p_date_started: '2026-10-19',
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toBe('Room 201 is full');
});

async function roomId(page: Page, roomNumber: string) {
  const res = await restAsPageUser(page, 'GET', `rooms?select=room_id&room_number=eq.${roomNumber}`);
  return ((await res.json()) as { room_id: number }[])[0].room_id;
}

test('manager swap, and an inactive manager loses access', async ({ page, browser }, info) => {
  const name = `Lara ${tag(info)}`;
  const username = `lara.${tag(info)}`;
  await registerTenant(browser, info, name, username, 'lara-pass-2026');
  await openTenants(page);
  await addTenant(page, name);
  await showRoom(page, '203');

  const assign = async (who: string) => {
    await page.getByRole('button', { name: 'Assign Manager' }).filter({ visible: true }).click();
    const dialog = page.getByRole('dialog');
    await selectStarting(dialog.getByLabel('Active Tenant'), `${who},`);
    await dialog.getByRole('button', { name: 'Assign' }).click();
    await expect(page.getByRole('dialog').filter({ hasText: 'Make Tenant Manager?' })).toBeVisible();
    await page.getByRole('button', { name: 'Yes, Assign' }).click();
    await expect(page.getByRole('dialog').filter({ hasText: 'Tenant Manager Assigned' })).toBeVisible();
    await page.getByRole('button', { name: 'OK' }).click();
  };

  await assign(name);
  await card(page, name).getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toContainText('Tenant Manager');
  await page.getByRole('button', { name: 'Close' }).click();
  await showRoom(page, '102');
  await card(page, 'Maria Reyes').getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).not.toContainText('Tenant Manager');
  await page.getByRole('button', { name: 'Close' }).click();
  await screen(page, info, 'M3', 'manager-swapped');

  // The new manager signs in and has the Manager tag; once marked inactive, the login stops working.
  const tenant = await asTenant(browser, info);
  await login(tenant.page, username, 'lara-pass-2026');
  await expect(tenant.page.getByText('Tenant Manager', { exact: true })).toBeVisible();
  await showRoom(page, '203');
  await markInactive(page, name);
  if (info.project.name !== 'laptop') await expect(page.getByText('Tenant Manager:')).toContainText('None');
  await tenant.page.reload();
  await expect(tenant.page).toHaveURL(/\/login$/);
  await tenant.page.getByLabel('Username or Email', { exact: true }).fill(username);
  await tenant.page.getByLabel('Password', { exact: true }).fill('lara-pass-2026');
  await tenant.page.getByRole('button', { name: 'Login' }).click();
  await expect(tenant.page.getByRole('dialog')).toContainText('Account Inactive');
  await tenant.ctx.close();

  // Hand the role back to Maria for the other tests.
  await assign('Maria Reyes');
});

test('a tenant reads only their own tenant record', async ({ page }) => {
  await login(page, 'rina.flores');
  const res = await restAsPageUser(page, 'GET', 'tenants?select=full_name');
  expect(await res.json()).toEqual([{ full_name: 'Rina Flores' }]);
  const history = await restAsPageUser(page, 'GET', 'room_assignments?select=tenant_id');
  expect(((await history.json()) as unknown[]).length).toBe(1);
  const add = await restAsPageUser(page, 'POST', 'rpc/assign_registered_tenant', { p_tenant_id: 1, p_room_id: 1, p_date_started: '2026-10-19' });
  expect(add.ok()).toBe(false);
  const insert = await restAsPageUser(page, 'POST', 'tenants', { full_name: 'X', contact_number: '0917 000 0000' });
  expect(insert.ok()).toBe(false);
});

test('M27: Edit Tenant refuses a full name or a contact number another active tenant has', async ({ page }) => {
  await openTenants(page);
  await showRoom(page, '101');
  await card(page, 'Luis Cruz').getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Full Name').fill('maria  REYES');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Invalid Input' })).toContainText('Full name has already been used');
  await page.getByRole('button', { name: 'OK' }).click();
  await dialog.getByLabel('Full Name').fill('Luis Cruz');
  await dialog.getByLabel('Contact #').fill('0917-123-4567'); // Maria's number, other spacing
  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Invalid Input' })).toContainText('Contact number has already been used');
});
