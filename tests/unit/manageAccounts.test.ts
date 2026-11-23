import { describe, expect, it } from 'vitest';
import { accountName, checkAccountEdit, editChanged, filterAccounts, type Account } from '@/lib/manageAccounts';

// M29 Manage Accounts (FR-038): the list filters and the Edit Account checks.
const acct = (over: Partial<Account>): Account => ({
  user_id: 'u', username: 'luis.cruz', status: 'active', created_at: '2026-10-01T00:00:00Z', tenant_id: 1, full_name: 'Luis Cruz',
  contact_number: '0917 000 0001', email: null, room_number: '101', is_manager: false, in_use: true, ...over,
});
const list = [
  acct({ user_id: 'a', username: 'luis.cruz', full_name: 'Luis Cruz' }),
  acct({ user_id: 'b', username: 'ana.lim', full_name: 'Ana Lim', status: 'inactive', room_number: null }),
  acct({ user_id: 'c', username: 'newbie', full_name: null, room_number: null, in_use: false }),
];

describe('Manage Accounts list', () => {
  it('shows active accounts under Active and inactive ones under Deleted', () => {
    expect(filterAccounts(list, 'active', '').map((a) => a.user_id)).toEqual(['a', 'c']);
    expect(filterAccounts(list, 'deleted', '').map((a) => a.user_id)).toEqual(['b']);
  });

  it('searches the full name or the username in any letter case', () => {
    expect(filterAccounts(list, 'active', 'CRUZ').map((a) => a.user_id)).toEqual(['a']);
    expect(filterAccounts(list, 'active', ' newb ').map((a) => a.user_id)).toEqual(['c']);
    expect(filterAccounts(list, 'deleted', 'ana.l').map((a) => a.user_id)).toEqual(['b']);
    expect(filterAccounts(list, 'active', 'zzyzx')).toEqual([]);
  });

  it('names an account by its full name, or its username when it has none', () => {
    expect(accountName(list[0])).toBe('Luis Cruz');
    expect(accountName(list[2])).toBe('newbie');
  });
});

describe('Edit Account checks', () => {
  it('lets an active tenant with a room be the tenant manager', () => {
    expect(checkAccountEdit(acct({}), { status: 'active', manager: 'yes' })).toBeNull();
    expect(checkAccountEdit(acct({}), { status: 'inactive', manager: 'no' })).toBeNull();
  });

  it('refuses the manager role for an inactive account or one with no room', () => {
    expect(checkAccountEdit(acct({}), { status: 'inactive', manager: 'yes' })).toBe('An inactive account cannot be the tenant manager.');
    expect(checkAccountEdit(acct({ room_number: null }), { status: 'active', manager: 'yes' })).toMatch(/^Only a tenant with a room/);
  });

  it('knows when nothing was changed', () => {
    expect(editChanged(acct({ is_manager: true }), { status: 'active', manager: 'yes' })).toBe(false);
    expect(editChanged(acct({}), { status: 'inactive', manager: 'no' })).toBe(true);
    expect(editChanged(acct({}), { status: 'active', manager: 'yes' })).toBe(true);
  });
});
