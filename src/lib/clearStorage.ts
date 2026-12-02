import { supabase } from '@/lib/supabase';
import { ownerApi } from '@/lib/ownerApi';
import { fileSize } from '@/lib/backups';
import { plainError } from '@/lib/utils';

// M31 Clear Storage (FR-040): the owner deletes one past month's GCash proof and bill photo files.
export interface ClearMonth {
  month: string; // 2026-10-01
  proofs: number;
  bill_photos: number;
  bytes: number;
}

export async function fetchClearMonths(): Promise<ClearMonth[]> {
  const { data, error } = await supabase.rpc('clear_months');
  if (error) throw plainError(error);
  return ((data ?? []) as ClearMonth[]).map((m) => ({ ...m, bytes: Number(m.bytes) }));
}

export const clearMonth = (month: string) =>
  ownerApi<{ month: string; proofs: number; billPhotos: number; bytes: number }>('/api/admin/storage', { month: month.slice(0, 7) }, 'Could not delete the files');

// "October 2026"
export const monthLabel = (month: string) =>
  new Date(`${month.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// "12 GCash proofs, 5 bill photos, 2.1 MB"
export const monthFiles = (m: { proofs: number; bill_photos: number; bytes: number }) =>
  `${plural(m.proofs, 'GCash proof', 'GCash proofs')}, ${plural(m.bill_photos, 'bill photo', 'bill photos')}, ${fileSize(m.bytes)}`;

export const CLEARED_TEXT = 'This photo was deleted to free up storage. The record is kept.';

// Opening a photo that Clear Storage deleted gives this message instead of a Storage error.
export async function photoError(bucket: 'proofs' | 'utility-bills', path: string, error: Error): Promise<Error> {
  const { data } = await supabase.from('cleared_files').select('path').eq('bucket_id', bucket).eq('path', path).maybeSingle();
  return data ? new Error(CLEARED_TEXT) : error;
}
