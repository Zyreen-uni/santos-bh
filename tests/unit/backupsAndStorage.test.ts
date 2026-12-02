// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteBackups, listBackups, readBackup, saveBackup } from '../../lib/backupStore';
import { backupDate, backupDetails, checkSummary, fileSize, TABLE_NAMES, type BackupCheck } from '@/lib/backups';
import { monthFiles, monthLabel } from '@/lib/clearStorage';
import { TABLES } from '../../lib/backup';

// M30 Backups (FR-039) and M31 Clear Storage (FR-040): the backup folder on this computer and the words on screen.
describe('backup store in a folder (BACKUP_DIR)', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'santos-store-'));
    process.env.BACKUP_DIR = dir;
  });
  afterEach(() => {
    delete process.env.BACKUP_DIR;
    rmSync(dir, { recursive: true, force: true });
  });

  it('saves, lists, reads and deletes a backup', async () => {
    expect(await listBackups()).toEqual([]);
    await saveBackup('backups/santos-bh-2026-11-24.json', '{"rooms":[]}');
    const [b] = await listBackups();
    expect(b).toMatchObject({ pathname: 'backups/santos-bh-2026-11-24.json', size: 12 });
    expect(Date.parse(b.uploadedAt)).not.toBeNaN();
    expect(await readBackup('backups/santos-bh-2026-11-24.json')).toBe('{"rooms":[]}');
    await deleteBackups([b.url]);
    expect(await listBackups()).toEqual([]);
    expect(await readBackup('backups/santos-bh-2026-11-24.json')).toBeNull();
  });

  it('refuses a path outside the folder', async () => {
    await expect(saveBackup('../outside.json', '{}')).rejects.toThrow('Bad backup path');
    await expect(readBackup('../../etc/hosts')).rejects.toThrow('Bad backup path');
  });
});

describe('Backups words', () => {
  it('shows the day, the Manila time and the size', () => {
    expect(backupDate('2026-11-24')).toBe('Nov 24, 2026');
    expect(backupDetails({ day: '2026-11-24', size: 46_080, savedAt: '2026-11-23T18:00:05Z' })).toBe('Saved 2:00 AM, 45 KB');
    expect(backupDetails({ day: '2026-11-24', size: 900, savedAt: '' })).toBe('900 B');
    expect(fileSize(2.25 * 1024 * 1024)).toBe('2.3 MB');
  });

  it('names every backed-up table in plain words', () => {
    for (const t of TABLES) expect(TABLE_NAMES[t], t).toBeTruthy();
  });

  const check = (over: Partial<BackupCheck>): BackupCheck => ({
    day: '2026-11-24', ok: true, missing: [], extra: [],
    tables: [{ table: 'rooms', backup: 5, now: 5 }, { table: 'activity_logs', backup: 440, now: 442 }], ...over,
  });

  it('says when every count matches, when some changed, and what is missing', () => {
    expect(checkSummary(check({ tables: [{ table: 'rooms', backup: 5, now: 5 }] }))).toBe('All 1 tables are in the backup (5 rows), and every row count matches the system now.');
    expect(checkSummary(check({}))).toBe('All 2 tables are in the backup (445 rows). 1 table has changed since the backup was made.');
    expect(checkSummary(check({ ok: false, missing: ['rooms'], tables: [{ table: 'rooms', backup: null, now: 5 }] }))).toBe('The backup is missing 1 of 1 tables: Rooms.');
    expect(checkSummary(check({ ok: false, error: 'The file cannot be read.' }))).toBe('The file cannot be read.');
  });
});

describe('Clear Storage words', () => {
  it('names the month and its files', () => {
    expect(monthLabel('2026-10-01')).toBe('October 2026');
    expect(monthFiles({ proofs: 12, bill_photos: 5, bytes: 2.1 * 1024 * 1024 })).toBe('12 GCash proofs, 5 bill photos, 2.1 MB');
    expect(monthFiles({ proofs: 1, bill_photos: 1, bytes: 9000 })).toBe('1 GCash proof, 1 bill photo, 9 KB');
  });
});
