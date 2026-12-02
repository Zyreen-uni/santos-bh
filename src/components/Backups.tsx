import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { btn } from '@/components/ui/buttons';
import { Chip } from '@/components/ui/Chip';
import { MessageDialog, Modal } from '@/components/ui/Modal';
import { backupDate, backupDetails, checkBackup, checkSummary, downloadBackup, fetchBackups, TABLE_NAMES, type BackupCheck } from '@/lib/backups';
import { cn } from '@/lib/utils';

// M30 Backups (FR-039, NFR-005), opened from Settings. The daily backups made at 2 AM, newest first, each with
// Download (the file as saved) and Check (every table in the file, with its rows then and now).
export function BackupsDialog({ onClose }: { onClose: () => void }) {
  const backups = useQuery({ queryKey: ['backups'], queryFn: fetchBackups });
  const [result, setResult] = useState<BackupCheck | null>(null);
  const [error, setError] = useState('');
  const check = useMutation({ mutationFn: checkBackup, onSuccess: setResult, onError: (e) => setError(e.message) });
  const download = useMutation({ mutationFn: downloadBackup, onError: (e) => setError(e.message) });
  const busyDay = check.isPending ? check.variables : download.isPending ? download.variables : null;

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={result ? `Backup Check, ${backupDate(result.day)}` : 'Backups'}
      description={result ? undefined : 'A copy of all the records is saved every day at 2 AM. The last 30 days are kept, and the 1st of each month.'}
    >
      {!result && (
        <div className="mt-4 flex flex-col gap-3.5">
          {backups.isPending && <p role="status" className="m-0 text-muted">Loading the backups...</p>}
          {backups.isError && <p role="alert" className="m-0 text-bad">Could not load the backups: {backups.error.message}</p>}
          {backups.data && backups.data.length === 0 && (
            <p className="m-0 py-4 text-center text-[15px] text-muted">No backups yet. The first one is made at 2 AM.</p>
          )}
          {backups.data && backups.data.length > 0 && (
            <ul aria-label="Backups" className="m-0 flex max-h-[50vh] list-none flex-col overflow-y-auto p-0">
              {backups.data.map((b) => (
                <li key={b.day} className="flex items-center gap-3 py-3 [&+&]:border-t [&+&]:border-line max-md:flex-wrap">
                  <span className="flex grow flex-col">
                    <span className="text-[15px] font-bold">{backupDate(b.day)}</span>
                    <span className="text-[13px] text-muted">{backupDetails(b)}</span>
                  </span>
                  <span className="flex gap-2 max-md:w-full">
                    <button
                      type="button"
                      className={cn(btn.soft, 'px-4 py-2 text-sm max-md:flex-1')}
                      aria-label={`Download the backup of ${backupDate(b.day)}`}
                      disabled={busyDay === b.day}
                      onClick={() => download.mutate(b.day)}
                    >
                      Download
                    </button>
                    <button
                      type="button"
                      className={cn(btn.navy, 'px-4 py-2 text-sm max-md:flex-1')}
                      aria-label={`Check the backup of ${backupDate(b.day)}`}
                      disabled={busyDay === b.day}
                      onClick={() => check.mutate(b.day)}
                    >
                      {check.isPending && check.variables === b.day ? 'Checking...' : 'Check'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className={btn.soft} onClick={onClose}>
            Close
          </button>
        </div>
      )}

      {result && (
        <div className="mt-4 flex flex-col gap-3.5">
          <p role="status" className={cn('m-0 rounded-field px-3 py-2.5 text-sm font-semibold', result.ok ? 'bg-ok-bg text-ok' : 'bg-bad-bg text-bad')}>
            {result.ok ? 'Backup OK. ' : 'Backup Incomplete. '}
            {checkSummary(result)}
          </p>
          <div className="max-h-[45vh] overflow-y-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Rows in the backup and in the system now</caption>
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-2 font-semibold">Table</th>
                  <th className="py-2 text-right font-semibold">In Backup</th>
                  <th className="py-2 text-right font-semibold">Now</th>
                  <th className="py-2 pl-3 font-semibold">
                    <span className="sr-only">Result</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.tables.map((t) => (
                  <tr key={t.table} className="border-t border-line">
                    <td className="py-2 font-semibold">{TABLE_NAMES[t.table] ?? t.table}</td>
                    <td className="py-2 text-right">{t.backup ?? 'Missing'}</td>
                    <td className="py-2 text-right">{t.now}</td>
                    <td className="py-2 pl-3">
                      {t.backup === null ? <Chip tone="bad">Missing</Chip> : t.backup === t.now ? <Chip tone="ok">Same</Chip> : <Chip tone="warn">Changed</Chip>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className={btn.soft} onClick={() => setResult(null)}>
            Back
          </button>
        </div>
      )}
      <MessageDialog open={!!error} onClose={() => setError('')} tone="bad" title="Could Not Open the Backup" message={error} />
    </Modal>
  );
}
