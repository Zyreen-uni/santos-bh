import { ownerApi, saveTextFile } from '@/lib/ownerApi';

// M30 Backups in Settings (FR-039, NFR-005): the daily copies of every table, made at 2 AM.
export interface Backup {
  day: string; // 2026-11-24
  size: number;
  savedAt: string; // ISO time, '' when not known
}

export interface BackupCheck {
  day: string;
  ok: boolean;
  tables: { table: string; backup: number | null; now: number }[];
  missing: string[];
  extra: string[];
  error?: string;
}

export const TABLE_NAMES: Record<string, string> = {
  profiles: 'Accounts', buildings: 'Buildings', rooms: 'Rooms', tenants: 'Tenants', room_assignments: 'Room assignments',
  billing_settings: 'Settings', tenant_manager: 'Tenant manager', utility_bills: 'Utility bills', monthly_bills: 'Monthly bills',
  payments: 'Payments', receipts: 'Receipts', concerns: 'Concerns', concern_messages: 'Concern replies',
  announcements: 'Announcements', activity_logs: 'History logs', archived_photos: 'Shrunk photos', cleared_files: 'Cleared files',
};

export const fetchBackups = async () => (await ownerApi<{ backups: Backup[] }>('/api/admin/backups', { action: 'list' }, 'Could not load the backups')).backups;

export const checkBackup = (day: string) => ownerApi<BackupCheck>('/api/admin/backups', { action: 'check', day }, 'Could not check the backup');

export async function downloadBackup(day: string) {
  const { name, content } = await ownerApi<{ name: string; content: string }>('/api/admin/backups', { action: 'download', day }, 'Could not download the backup');
  saveTextFile(content, name);
}

// "Nov 24, 2026"
export const backupDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// "Saved 2:00 AM, 45 KB"
export function backupDetails(b: Backup) {
  const time = b.savedAt ? new Date(b.savedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }) : '';
  return `${time ? `Saved ${time}, ` : ''}${fileSize(b.size)}`;
}

export function fileSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

// The words under the check: all tables there, and how many changed since the backup.
export function checkSummary(c: BackupCheck) {
  if (c.error) return c.error;
  if (!c.ok) return `The backup is missing ${c.missing.length} of ${c.tables.length} tables: ${c.missing.map((t) => TABLE_NAMES[t] ?? t).join(', ')}.`;
  const changed = c.tables.filter((t) => t.backup !== t.now).length;
  const rows = c.tables.reduce((n, t) => n + (t.backup ?? 0), 0);
  return changed === 0
    ? `All ${c.tables.length} tables are in the backup (${rows.toLocaleString('en-US')} rows), and every row count matches the system now.`
    : `All ${c.tables.length} tables are in the backup (${rows.toLocaleString('en-US')} rows). ${changed} ${changed === 1 ? 'table has' : 'tables have'} changed since the backup was made.`;
}
