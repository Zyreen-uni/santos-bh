// Where the daily backups live (NFR-005, M30). On Vercel: the private Vercel Blob store (BLOB_READ_WRITE_TOKEN).
// On this computer (dev and the e2e tests): the folder in BACKUP_DIR, written by npm run seed, so the app's Backups
// page and the backup job can run without a Vercel account. BACKUP_DIR is never set on Vercel.
import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { del, get, list, put } from '@vercel/blob';

export interface StoredBackup {
  pathname: string; // backups/santos-bh-2026-11-24.json
  url: string; // what deleteBackups takes
  size: number;
  uploadedAt: string; // ISO time
}

const folder = () => process.env.BACKUP_DIR;
const PREFIX = 'backups/';
const inFolder = (dir: string, pathname: string) => {
  const file = path.resolve(dir, pathname);
  if (!file.startsWith(path.resolve(dir) + path.sep)) throw new Error('Bad backup path');
  return file;
};

export async function saveBackup(pathname: string, text: string): Promise<{ pathname: string }> {
  const dir = folder();
  if (dir) {
    const file = inFolder(dir, pathname);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
    return { pathname };
  }
  const blob = await put(pathname, text, { access: 'private', contentType: 'application/json', allowOverwrite: true });
  return { pathname: blob.pathname };
}

export async function listBackups(): Promise<StoredBackup[]> {
  const dir = folder();
  if (dir) {
    const names = await readdir(path.resolve(dir, PREFIX)).catch(() => [] as string[]);
    const out: StoredBackup[] = [];
    for (const name of names.filter((n) => n.endsWith('.json'))) {
      const s = await stat(inFolder(dir, PREFIX + name));
      out.push({ pathname: PREFIX + name, url: PREFIX + name, size: s.size, uploadedAt: s.mtime.toISOString() });
    }
    return out;
  }
  const out: StoredBackup[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: PREFIX, cursor });
    for (const b of page.blobs) out.push({ pathname: b.pathname, url: b.url, size: b.size, uploadedAt: b.uploadedAt ? new Date(b.uploadedAt).toISOString() : '' });
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

export async function deleteBackups(urls: string[]): Promise<void> {
  if (!urls.length) return;
  const dir = folder();
  if (dir) {
    for (const u of urls) await unlink(inFolder(dir, u));
    return;
  }
  await del(urls);
}

// The file's text, or null when there is no such backup.
export async function readBackup(pathname: string): Promise<string | null> {
  const dir = folder();
  if (dir) return readFile(inFolder(dir, pathname), 'utf8').catch(() => null);
  const result = await get(pathname, { access: 'private', useCache: false });
  if (!result || result.statusCode !== 200) return null;
  return new Response(result.stream).text();
}
