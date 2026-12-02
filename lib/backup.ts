// The daily backup's contents (NFR-005): every table of the public schema, read in pages of 1,000 rows.
// Used by api/cron/backup and by the restore tests (tests/db/restore.mjs), so both see the same file.
import type { SupabaseClient } from '@supabase/supabase-js';

// Every table of the public schema with its primary key. Pages are read in key order: without an order, Postgres may
// return the rows of two page requests in different orders, and a page could repeat or skip rows.
// tests/db/restore.mjs fails when the database has a table that is not here, or a different key.
export const KEYS: Record<string, string[]> = {
  profiles: ['id'], buildings: ['building_id'], rooms: ['room_id'], tenants: ['tenant_id'],
  room_assignments: ['assignment_id'], billing_settings: ['setting_id'], tenant_manager: ['setting_id'],
  utility_bills: ['utility_bill_id'], monthly_bills: ['bill_id'], payments: ['payment_id'], receipts: ['receipt_id'],
  concerns: ['concern_id'], concern_messages: ['message_id'], announcements: ['announcement_id'],
  activity_logs: ['log_id'], archived_photos: ['bucket_id', 'path'], cleared_files: ['bucket_id', 'path'],
};
export const TABLES = Object.keys(KEYS);

export async function dumpTables(client: SupabaseClient): Promise<{ dump?: Record<string, unknown[]>; error?: string }> {
  const dump: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    dump[table] = [];
    for (let from = 0; ; from += 1000) {
      let query = client.from(table).select('*');
      for (const key of KEYS[table]) query = query.order(key);
      const { data, error } = await query.range(from, from + 999);
      if (error) return { error: `${table}: ${error.message}` };
      dump[table].push(...data);
      if (data.length < 1000) break;
    }
  }
  return { dump };
}
