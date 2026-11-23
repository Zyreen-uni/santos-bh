import { supabase } from '@/lib/supabase';
import { plainError } from '@/lib/utils';

// M29 Manage Accounts (FR-038): the owner's list of tenant logins in Settings.
export type Account = {
  user_id: string;
  username: string;
  status: 'active' | 'inactive';
  created_at: string;
  tenant_id: number | null;
  full_name: string | null;
  contact_number: string | null;
  email: string | null;
  room_number: string | null;
  is_manager: boolean;
  in_use: boolean; // has history (a room, bills, payments, concerns...): Delete Permanently is not offered
};

export type AccountView = 'active' | 'deleted';

export async function fetchAccounts(): Promise<Account[]> {
  const { data, error } = await supabase.rpc('account_list');
  if (error) throw plainError(error);
  return (data ?? []) as Account[];
}

export const accountName = (a: Account) => a.full_name?.trim() || a.username;

// Active shows the accounts that can log in; Deleted shows the ones made inactive (Restore brings them back).
// The search matches the full name or the username, in any letter case.
export function filterAccounts(accounts: Account[], view: AccountView, search: string) {
  const text = search.trim().toLowerCase();
  return accounts.filter(
    (a) =>
      (view === 'active' ? a.status === 'active' : a.status === 'inactive') &&
      (!text || accountName(a).toLowerCase().includes(text) || a.username.toLowerCase().includes(text)),
  );
}

export type AccountForm = { status: 'active' | 'inactive'; manager: 'yes' | 'no' };

// Edit Account: the tenant manager enters the utility bills, so it must be an active tenant with a room (FR-023).
export function checkAccountEdit(account: Account, form: AccountForm): string | null {
  if (form.manager === 'yes' && form.status !== 'active') return 'An inactive account cannot be the tenant manager.';
  if (form.manager === 'yes' && !account.room_number) return 'Only a tenant with a room can be the tenant manager. Give a room in Manage Tenants first.';
  if (form.manager === 'yes' && !account.tenant_id) return 'This account has no tenant record.';
  return null;
}

export const editChanged = (account: Account, form: AccountForm) =>
  form.status !== account.status || (form.manager === 'yes') !== account.is_manager;

// Saves Edit Account: the status first (making an account inactive also ends its manager role), then the manager.
export async function saveAccountEdit(account: Account, form: AccountForm) {
  if (form.status !== account.status) {
    const { error } = await supabase.rpc('set_account_status', { p_user_id: account.user_id, p_status: form.status });
    if (error) throw plainError(error);
  }
  const wantManager = form.manager === 'yes';
  const isManager = account.is_manager && form.status === 'active';
  if (wantManager && !isManager) {
    const { error } = await supabase.from('tenant_manager').upsert({ setting_id: 1, tenant_id: account.tenant_id, assigned_at: new Date().toISOString() });
    if (error) throw plainError(error);
  } else if (!wantManager && isManager) {
    const { error } = await supabase.from('tenant_manager').delete().eq('tenant_id', account.tenant_id!);
    if (error) throw plainError(error);
  }
}

export async function setAccountStatus(account: Account, status: 'active' | 'inactive') {
  const { error } = await supabase.rpc('set_account_status', { p_user_id: account.user_id, p_status: status });
  if (error) throw plainError(error);
}

export async function deleteAccountPermanently(account: Account) {
  const { error } = await supabase.rpc('delete_account_permanently', { p_user_id: account.user_id });
  if (error) throw plainError(error);
}
