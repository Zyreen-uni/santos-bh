import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Chip } from '@/components/ui/Chip';
import { btn } from '@/components/ui/buttons';
import { SelectField } from '@/components/ui/Field';
import { ConfirmDialog, MessageDialog, Modal } from '@/components/ui/Modal';
import {
  accountName, checkAccountEdit, deleteAccountPermanently, editChanged, fetchAccounts, filterAccounts, saveAccountEdit, setAccountStatus,
  type Account, type AccountForm, type AccountView,
} from '@/lib/manageAccounts';
import { cn } from '@/lib/utils';

type Message = { title: string; text?: string; tone: 'ok' | 'bad' } | null;
type Asking = 'delete' | 'restore' | 'forever' | null;

// M29 Manage Accounts (FR-038), opened from Settings. One popup: the list of tenant logins (search, Active / Deleted),
// and the selected account with Edit, Delete (inactive, can be restored) and Delete Permanently (no history only).
export function ManageAccountsDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: fetchAccounts });
  const [view, setView] = useState<AccountView>('active');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<Asking>(null);
  const [message, setMessage] = useState<Message>(null);
  const all = accounts.data ?? [];
  const selected = all.find((a) => a.user_id === selectedId) ?? null;
  const shown = filterAccounts(all, view, search);
  const count = (v: AccountView) => filterAccounts(all, v, '').length;

  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['accounts'] }), queryClient.invalidateQueries({ queryKey: ['tenants'] })]);
  };
  const act = useMutation({
    mutationFn: async ({ kind, account }: { kind: Exclude<Asking, null>; account: Account }) => {
      if (kind === 'forever') await deleteAccountPermanently(account);
      else await setAccountStatus(account, kind === 'delete' ? 'inactive' : 'active');
      return { kind, account };
    },
    onSuccess: async ({ kind, account }) => {
      await refresh();
      setAsking(null);
      const name = accountName(account);
      if (kind === 'forever') {
        setSelectedId(null);
        setMessage({ title: 'Account Deleted Permanently', text: `The account of ${name} is removed for good.`, tone: 'ok' });
      } else if (kind === 'delete') {
        setMessage({ title: 'Account Deleted', text: `${name} can no longer log in. You can restore the account from Deleted.`, tone: 'ok' });
      } else {
        setMessage({ title: 'Account Restored', text: `${name} can log in again. Give a room in Manage Tenants if needed.`, tone: 'ok' });
      }
    },
    onError: (e) => {
      setAsking(null);
      setMessage({ title: 'Could Not Save', text: e.message, tone: 'bad' });
    },
  });

  const filterButton = (v: AccountView, label: string) => (
    <button
      type="button"
      aria-pressed={view === v}
      onClick={() => setView(v)}
      className={cn(
        'cursor-pointer rounded-full border-0 px-4 py-2 text-sm font-bold',
        view === v ? 'bg-navy text-white' : 'bg-page text-navy hover:bg-soft-blue',
      )}
    >
      {label} ({count(v)})
    </button>
  );

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={selected ? accountName(selected) : 'Manage Accounts'}
      description={selected ? `Username: ${selected.username}` : 'Select an account to edit or delete it.'}
    >
      {accounts.isPending && <p role="status" className="mt-4 text-muted">Loading accounts...</p>}
      {accounts.isError && <p role="alert" className="mt-4 text-bad">Could not load the accounts: {accounts.error.message}</p>}

      {accounts.data && !selected && (
        <div className="mt-4 flex flex-col gap-3.5">
          <label className="flex items-center gap-2.5 rounded-field border border-line-strong bg-soft px-4 py-3">
            <Search size={18} className="text-muted" aria-hidden />
            <span className="sr-only">Search name or username</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or username"
              className="w-full border-0 bg-transparent text-base text-ink outline-none"
            />
          </label>
          <div className="flex gap-2" role="group" aria-label="Show">
            {filterButton('active', 'Active')}
            {filterButton('deleted', 'Deleted')}
          </div>
          {shown.length === 0 ? (
            <p className="m-0 py-4 text-center text-[15px] text-muted">No Account Found</p>
          ) : (
            <ul aria-label="Accounts" className="m-0 flex max-h-[50vh] list-none flex-col overflow-y-auto p-0">
              {shown.map((a) => (
                <li key={a.user_id} className="[&+&]:border-t [&+&]:border-line">
                  <button
                    type="button"
                    onClick={() => setSelectedId(a.user_id)}
                    className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-1 py-3 text-left text-ink hover:bg-page"
                  >
                    <span className="flex grow flex-col">
                      <span className="text-[15px] font-bold">{accountName(a)}</span>
                      <span className="text-[13px] text-muted">
                        {a.username}
                        {a.room_number ? `, Room ${a.room_number}` : ', no room'}
                      </span>
                    </span>
                    {a.is_manager && <Chip tone="warn">Manager</Chip>}
                    {a.status === 'inactive' && <Chip tone="off">Deleted</Chip>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className={btn.soft} onClick={onClose}>
            Close
          </button>
        </div>
      )}

      {selected && (
        <div className="mt-4 flex flex-col gap-4">
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[15px]">
            <dt className="text-muted">Status</dt>
            <dd className="m-0">{selected.status === 'active' ? <Chip tone="ok">Active</Chip> : <Chip tone="off">Deleted</Chip>}</dd>
            <dt className="text-muted">Room</dt>
            <dd className="m-0 font-semibold">{selected.room_number ? `Room ${selected.room_number}` : 'No room'}</dd>
            <dt className="text-muted">Contact #</dt>
            <dd className="m-0 font-semibold">{selected.contact_number || 'None'}</dd>
            <dt className="text-muted">Email</dt>
            <dd className="m-0 font-semibold break-all">{selected.email || 'None'}</dd>
            <dt className="text-muted">Tenant Manager</dt>
            <dd className="m-0 font-semibold">{selected.is_manager ? 'Yes' : 'No'}</dd>
          </dl>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className={btn.navy} onClick={() => setEditing(true)}>
              Edit
            </button>
            {selected.status === 'active' ? (
              <button type="button" className={btn.danger} onClick={() => setAsking('delete')}>
                Delete
              </button>
            ) : (
              <button type="button" className={btn.primary} onClick={() => setAsking('restore')}>
                Restore
              </button>
            )}
            {!selected.in_use && (
              <button type="button" className={cn(btn.danger, 'col-span-2')} onClick={() => setAsking('forever')}>
                Delete Permanently
              </button>
            )}
            <button type="button" className={cn(btn.soft, 'col-span-2')} onClick={() => setSelectedId(null)}>
              Back
            </button>
          </div>
          {selected.in_use && (
            <p className="m-0 text-[13px] text-muted">This account has history (a room, bills, payments or concerns), so it can only be deleted, not deleted permanently.</p>
          )}
        </div>
      )}

      {selected && editing && (
        <EditAccountDialog
          account={selected}
          onClose={() => setEditing(false)}
          onSaved={async (m) => {
            await refresh();
            setEditing(false);
            setMessage(m);
          }}
        />
      )}
      <ConfirmDialog
        open={!!selected && asking === 'delete'}
        title="Delete this account?"
        message={`${selected ? accountName(selected) : ''} can no longer log in and the room ends. Bills, payments and history are kept. You can restore the account later.`}
        confirmLabel="Yes, Delete"
        danger
        busy={act.isPending}
        onConfirm={() => selected && act.mutate({ kind: 'delete', account: selected })}
        onCancel={() => setAsking(null)}
      />
      <ConfirmDialog
        open={!!selected && asking === 'restore'}
        title="Restore this account?"
        message={`${selected ? accountName(selected) : ''} can log in again.`}
        confirmLabel="Yes, Restore"
        busy={act.isPending}
        onConfirm={() => selected && act.mutate({ kind: 'restore', account: selected })}
        onCancel={() => setAsking(null)}
      />
      <ConfirmDialog
        open={!!selected && asking === 'forever'}
        title="Delete this account permanently?"
        message={`The login and record of ${selected ? accountName(selected) : ''} are removed for good. This cannot be undone.`}
        confirmLabel="Yes, Delete Permanently"
        danger
        busy={act.isPending}
        onConfirm={() => selected && act.mutate({ kind: 'forever', account: selected })}
        onCancel={() => setAsking(null)}
      />
      <MessageDialog open={!!message} onClose={() => setMessage(null)} tone={message?.tone ?? 'ok'} title={message?.title ?? ''} message={message?.text} />
    </Modal>
  );
}

// Edit Account: Status (Active or Inactive) and Tenant Manager (Yes or No).
function EditAccountDialog({ account, onClose, onSaved }: { account: Account; onClose: () => void; onSaved: (m: Message) => void }) {
  const [form, setForm] = useState<AccountForm>({ status: account.status, manager: account.is_manager ? 'yes' : 'no' });
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => saveAccountEdit(account, form),
    onSuccess: () => onSaved({ title: 'Account Updated', text: `The account of ${accountName(account)} is saved.`, tone: 'ok' }),
    onError: (e) => setError(e.message),
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = checkAccountEdit(account, form);
    if (problem) setError(problem);
    else if (!editChanged(account, form)) onClose();
    else save.mutate();
  }
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title="Edit Account" description={`For ${accountName(account)} (${account.username}).`}>
      <form onSubmit={onSubmit} noValidate className="mt-4 flex flex-col gap-4">
        <SelectField
          label="Status"
          value={form.status}
          onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as AccountForm['status'] }))}
          options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]}
        />
        <SelectField
          label="Tenant Manager"
          value={form.manager}
          onChange={(e) => setForm((f) => ({ ...f, manager: e.target.value as AccountForm['manager'] }))}
          options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]}
        />
        <p className="m-0 text-[13px] text-muted">Inactive stops the login and ends the room. Only one tenant manager at a time.</p>
        <div className="mt-1 flex gap-2.5">
          <button type="button" className={cn(btn.soft, 'flex-1')} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={cn(btn.primary, 'flex-[2]')} disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
      <MessageDialog open={!!error} onClose={() => setError('')} tone="bad" title="Invalid Input" message={error} />
    </Modal>
  );
}
