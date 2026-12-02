import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { btn } from '@/components/ui/buttons';
import { ConfirmDialog, MessageDialog, Modal } from '@/components/ui/Modal';
import { fileSize } from '@/lib/backups';
import { clearMonth, fetchClearMonths, monthFiles, monthLabel, type ClearMonth } from '@/lib/clearStorage';
import { cn } from '@/lib/utils';

type Message = { title: string; text?: string; tone: 'ok' | 'bad' } | null;

// M31 Clear Storage (FR-040), opened from the Storage Used card on the Dashboard. The owner picks a past month and
// deletes its GCash proof and bill photo files. Payments, receipts and bills stay.
export function ClearStorageDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const months = useQuery({ queryKey: ['clear-months'], queryFn: fetchClearMonths });
  const [picked, setPicked] = useState<ClearMonth | null>(null);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const clear = useMutation({
    mutationFn: (m: ClearMonth) => clearMonth(m.month),
    onSuccess: async (out, m) => {
      setAsking(false);
      setPicked(null);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['clear-months'] }), queryClient.invalidateQueries({ queryKey: ['dashboard'] })]);
      setMessage({ title: 'Files Deleted', text: `The photos of ${monthLabel(m.month)} are deleted. ${fileSize(out.bytes)} of storage is free again.`, tone: 'ok' });
    },
    onError: (e) => {
      setAsking(false);
      setMessage({ title: 'Could Not Delete', text: e.message, tone: 'bad' });
    },
  });

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Clear Storage"
      description="Pick a past month to delete its GCash proof and bill photo files. Payments, receipts and bills stay."
    >
      <div className="mt-4 flex flex-col gap-3.5">
        {months.isPending && <p role="status" className="m-0 text-muted">Loading the months...</p>}
        {months.isError && <p role="alert" className="m-0 text-bad">Could not load the months: {months.error.message}</p>}
        {months.data && months.data.length === 0 && (
          <p className="m-0 py-4 text-center text-[15px] text-muted">No old files to delete. Only photos from past months can be deleted.</p>
        )}
        {months.data && months.data.length > 0 && (
          <div role="radiogroup" aria-label="Month" className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
            {months.data.map((m) => (
              <button
                key={m.month}
                type="button"
                role="radio"
                aria-checked={picked?.month === m.month}
                onClick={() => setPicked(m)}
                className={cn(
                  'flex cursor-pointer flex-col rounded-field border-2 px-4 py-3 text-left',
                  picked?.month === m.month ? 'border-blue bg-soft-blue' : 'border-line bg-card hover:bg-page',
                )}
              >
                <span className="text-[15px] font-bold text-ink">{monthLabel(m.month)}</span>
                <span className="text-[13px] text-muted">{monthFiles(m)}</span>
              </button>
            ))}
          </div>
        )}
        <p className="m-0 text-[13px] text-muted">
          Download the GCash proofs first in Payments if you need a copy. Pending payments and this month are never deleted.
        </p>
        <div className="flex gap-2.5">
          <button type="button" className={cn(btn.soft, 'flex-1')} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={cn(btn.danger, 'flex-[2]')} disabled={!picked || clear.isPending} onClick={() => setAsking(true)}>
            Delete Files
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={!!picked && asking}
        title="Delete these files?"
        message={picked ? `${monthFiles(picked)} of ${monthLabel(picked.month)} will be deleted for good. Payments, receipts and bills stay.` : ''}
        confirmLabel="Yes, Delete"
        danger
        busy={clear.isPending}
        onConfirm={() => picked && clear.mutate(picked)}
        onCancel={() => setAsking(false)}
      />
      <MessageDialog open={!!message} onClose={() => setMessage(null)} tone={message?.tone ?? 'ok'} title={message?.title ?? ''} message={message?.text} />
    </Modal>
  );
}
