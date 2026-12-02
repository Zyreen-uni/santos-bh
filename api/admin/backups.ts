// POST /api/admin/backups  M30 Backups in Settings (FR-039, NFR-005). Owner only.
//   { "action": "list" }                              -> { backups: [{ day, size, savedAt }] }, newest first
//   { "action": "download", "day": "2026-11-24" }     -> { name, content } (the backup file as saved)
//   { "action": "check", "day": "2026-11-24" }        -> { day, ok, tables: [{ table, backup, now }], missing, extra }
// "check" opens the file and compares the rows of each table with the database now. A table changed since the
// backup (a new history log, a new payment) shows a different count; that is expected for an older backup.
import { admin, requireAdmin } from '../../lib/supabaseAdmin.js';
import { TABLES } from '../../lib/backup.js';
import { listBackups, readBackup } from '../../lib/backupStore.js';
import { backupDay } from '../../lib/cron.js';
import { HttpError, type ApiRequest, type ApiResponse } from '../../lib/http.js';

interface Body {
  action?: string;
  day?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function openBackup(day: unknown) {
  if (typeof day !== 'string' || !DAY.test(day)) throw new HttpError(400, 'Pick a backup day');
  const name = `santos-bh-${day}.json`;
  const text = await readBackup(`backups/${name}`);
  if (text === null) throw new HttpError(404, 'This backup is no longer there');
  return { name, text };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
    await requireAdmin(req);
    const { action, day } = (req.body || {}) as Body;

    if (action === 'list') {
      const backups = (await listBackups())
        .map((b) => ({ day: backupDay(b.pathname), size: b.size, savedAt: b.uploadedAt }))
        .filter((b): b is { day: string; size: number; savedAt: string } => !!b.day)
        .sort((a, b) => b.day.localeCompare(a.day));
      return res.status(200).json({ backups });
    }

    if (action === 'download') {
      const { name, text } = await openBackup(day);
      return res.status(200).json({ name, content: text });
    }

    if (action === 'check') {
      const { text } = await openBackup(day);
      let dump: Record<string, unknown>;
      try {
        dump = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return res.status(200).json({ day, ok: false, tables: [], missing: TABLES, extra: [], error: 'The file cannot be read.' });
      }
      const tables: { table: string; backup: number | null; now: number }[] = [];
      for (const table of TABLES) {
        const { count, error } = await admin().from(table).select('*', { count: 'exact', head: true });
        if (error) return res.status(500).json({ error: `${table}: ${error.message}` });
        const rows = dump[table];
        tables.push({ table, backup: Array.isArray(rows) ? rows.length : null, now: count ?? 0 });
      }
      const missing = tables.filter((t) => t.backup === null).map((t) => t.table);
      const extra = Object.keys(dump).filter((t) => !TABLES.includes(t));
      return res.status(200).json({ day, ok: missing.length === 0, tables, missing, extra });
    }

    res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    res.status(e instanceof HttpError ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
