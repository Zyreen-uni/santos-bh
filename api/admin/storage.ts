// POST /api/admin/storage  body: { "month": "2026-10" }   M31 Clear Storage (FR-040). Owner only.
// Deletes the GCash proof and bill photo files of one past month to free up file storage. The payments, receipts and
// bills stay; the files are listed in cleared_files so the app says "deleted to free up storage" when one is opened.
// Never the current month (Manila time) and never the proof of a payment that is still Pending (files_to_clear).
// One history row: the month, the number of files and the size.
import { admin, requireAdmin } from '../../lib/supabaseAdmin.js';
import { dayPH } from '../../lib/cron.js';
import { HttpError, type ApiRequest, type ApiResponse } from '../../lib/http.js';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CHUNK = 100;

interface FileRow {
  bucket_id: 'proofs' | 'utility-bills';
  path: string;
  month: string;
  bytes: number;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
    const owner = await requireAdmin(req);
    const { month } = (req.body || {}) as { month?: unknown };
    if (typeof month !== 'string' || !MONTH.test(month)) return res.status(400).json({ error: 'Pick a month' });
    if (month >= dayPH(new Date()).slice(0, 7)) return res.status(400).json({ error: 'Only the files of past months can be deleted' });

    const { data, error } = await admin().rpc('files_to_clear', { p_month: `${month}-01` });
    if (error) return res.status(500).json({ error: error.message });
    const files = (data ?? []) as FileRow[];
    if (!files.length) return res.status(404).json({ error: 'This month has no files left to delete' });

    // Delete from Storage first, then write down what is gone. A file Storage could not find is gone already.
    for (const bucket of ['proofs', 'utility-bills'] as const) {
      const paths = files.filter((f) => f.bucket_id === bucket).map((f) => f.path);
      for (let i = 0; i < paths.length; i += CHUNK) {
        const { error: removeError } = await admin().storage.from(bucket).remove(paths.slice(i, i + CHUNK));
        if (removeError) return res.status(500).json({ error: `Could not delete the files: ${removeError.message}` });
      }
    }
    const { error: listError } = await admin().from('cleared_files').insert(
      files.map((f) => ({ bucket_id: f.bucket_id, path: f.path, month: f.month, bytes: f.bytes, cleared_by: owner.id })),
    );
    if (listError) return res.status(500).json({ error: `The files are deleted, but the list failed: ${listError.message}` });

    const proofs = files.filter((f) => f.bucket_id === 'proofs').length;
    const billPhotos = files.length - proofs;
    const bytes = files.reduce((n, f) => n + Number(f.bytes || 0), 0);
    const { data: me } = await admin().from('profiles').select('username').eq('id', owner.id).maybeSingle();
    const { error: logError } = await admin().from('activity_logs').insert({
      actor_id: owner.id, actor_name: me?.username ?? null, action: 'delete', table_name: 'storage_files',
      record_id: month, tenant_id: null, old_data: { billing_month: `${month}-01`, proofs, bill_photos: billPhotos, bytes }, new_data: null,
    });
    if (logError) return res.status(500).json({ error: `The files are deleted, but the history log failed: ${logError.message}` });
    res.status(200).json({ month, proofs, billPhotos, bytes });
  } catch (e) {
    res.status(e instanceof HttpError ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
