// Loads a daily backup file (api/cron/backup, NFR-005) back into the database, so records survive a system failure.
//   npm run restore -- <backup file> [--replace]
// The backup file is backups/santos-bh-<date>.json, downloaded from the Vercel Blob store. The target database is
// DATABASE_URL (Supabase: Connect > Session pooler connection string), or the local Supabase when it is not set.
// All or nothing: one transaction. It refuses a database that already has app data unless --replace is given.
// The login accounts are not in the backup: every profile in the file needs its login in the target database.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Tables a fresh database already fills from the migrations: the two buildings and the default settings.
const SEEDED = ['buildings', 'billing_settings'];

// Checks the file before anything is touched. tables: the public tables of the target database.
export function checkDump(dump, tables) {
  if (!dump || typeof dump !== 'object' || Array.isArray(dump)) return { errors: ['The file is not a backup: expected one list of rows per table.'], missing: [] };
  const errors = [];
  for (const [table, rows] of Object.entries(dump)) {
    if (!tables.includes(table)) errors.push(`The database has no table "${table}".`);
    else if (!Array.isArray(rows)) errors.push(`"${table}" is not a list of rows.`);
    else if (rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) errors.push(`"${table}" has a row that is not a record.`);
  }
  return { errors, missing: tables.filter((t) => !(t in dump)) };
}

// Parents before children: fks is a list of [child, parent] table pairs. A table that refers to itself is fine.
export function restoreOrder(tables, fks) {
  const order = [];
  const left = new Set(tables);
  while (left.size) {
    const ready = [...left].filter((t) => !fks.some(([child, parent]) => child === t && parent !== t && left.has(parent)));
    if (!ready.length) throw new Error(`The tables refer to each other in a loop: ${[...left].join(', ')}`);
    for (const t of ready.sort()) { order.push(t); left.delete(t); }
  }
  return order;
}

const q = (name) => `"${name.replace(/"/g, '""')}"`;

// Restores inside the caller's transaction (the caller begins, and commits or rolls back).
// Returns { counts: { table: rows }, missing: [tables not in the file, left empty] }.
export async function restoreBackup(db, dump, { replace = false } = {}) {
  const tables = (await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.tablename);
  const { errors, missing } = checkDump(dump, tables);
  if (errors.length) throw new Error(errors.join('\n'));

  if (!replace) {
    const full = [];
    for (const t of tables.filter((t) => !SEEDED.includes(t))) {
      if ((await db.query(`select exists (select 1 from public.${q(t)}) as has`)).rows[0].has) full.push(t);
    }
    if (full.length) throw new Error(`The database already has data (${full.join(', ')}). Run again with --replace to overwrite it.`);
  }

  const lost = (await db.query(
    `select p->>'username' as username from jsonb_array_elements($1::jsonb) p
      where not exists (select 1 from auth.users u where u.id = (p->>'id')::uuid)`, [JSON.stringify(dump.profiles ?? [])])).rows;
  if (lost.length) {
    throw new Error(`These profiles have no login in this database: ${lost.map((r) => r.username).join(', ')}. Create the logins first.`);
  }

  const fks = (await db.query(
    `select child.relname as child, parent.relname as parent from pg_constraint c
       join pg_class child on child.oid = c.conrelid
       join pg_class parent on parent.oid = c.confrelid and parent.relnamespace = 'public'::regnamespace
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)).rows;
  const order = restoreOrder(tables, fks.map((r) => [r.child, r.parent]));

  // Off while loading: the history log, joiner bills and the guards would act on restored rows.
  // "user" triggers only: the foreign key checks stay on.
  for (const t of tables) await db.query(`alter table public.${q(t)} disable trigger user`);
  await db.query(`truncate ${tables.map((t) => `public.${q(t)}`).join(', ')}`);

  const counts = {};
  for (const t of order) {
    const rows = dump[t] ?? [];
    counts[t] = rows.length;
    if (!rows.length) continue;
    const cols = (await db.query(
      `select attname from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped and attgenerated = ''
        order by attnum`, [`public.${t}`])).rows.map((r) => q(r.attname)).join(', ');
    await db.query(
      `insert into public.${q(t)} (${cols}) overriding system value
       select ${cols} from jsonb_populate_recordset(null::public.${q(t)}, $1::jsonb)`, [JSON.stringify(rows)]);
  }
  for (const t of tables) await db.query(`alter table public.${q(t)} enable trigger user`);

  // The ID counters continue after the highest restored ID, and receipt numbers after the highest OR- number.
  const identities = (await db.query(
    `select table_name, column_name from information_schema.columns
      where table_schema = 'public' and is_identity = 'YES'`)).rows;
  for (const { table_name: t, column_name: c } of identities) {
    await db.query(`select setval(pg_get_serial_sequence($1, $2), coalesce((select max(${q(c)}) from public.${q(t)}), 0) + 1, false)`, [`public.${t}`, c]);
  }
  await db.query(`select setval('public.receipt_number_seq',
    coalesce((select max(substring(receipt_number from '[0-9]+')::bigint) from public.receipts), 0) + 1, false)`);
  return { counts, missing };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('Usage: npm run restore -- <backup file> [--replace]');
    process.exit(1);
  }
  const dump = JSON.parse(readFileSync(file, 'utf8'));
  let url = process.env.DATABASE_URL;
  if (!url) url = (await import('./local-env.mjs')).localSupabase().dbUrl;
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  console.log(`Restoring ${path.basename(file)} into ${new URL(url).host} ...`);
  try {
    await db.query('begin');
    const { counts, missing } = await restoreBackup(db, dump, { replace: args.includes('--replace') });
    await db.query('commit');
    for (const [t, n] of Object.entries(counts)) console.log(`  ${t.padEnd(18)} ${n} rows`);
    if (missing.length) console.log(`Not in this file, left empty: ${missing.join(', ')}`);
    console.log('Done. The photos in Storage are not in the backup and were not touched.');
  } catch (e) {
    await db.query('rollback').catch(() => {});
    console.error(`Nothing was changed. ${e.message}`);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
