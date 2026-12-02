// M22 Backup restore (NFR-005), BE-IT-659 upward: a backup made by the real backup code loads back into the
// database. The backup reads through the API (PostgREST) with the service role, which cannot see the database test
// transaction, so these run after it, on the committed seed (npm run seed). Each test runs in its own transaction
// and is rolled back; the sequences are put back after each one (setval is not rolled back).
import { createServer } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { restoreBackup } from '../../scripts/restore.mjs';

const KEPT = ['buildings', 'billing_settings']; // a fresh database has these from the migrations

export function restoreCases() {
  return [
    {
      id: 'BE-IT-659', req: 'NFR-005', module: 'M22', title: 'the daily backup covers every table of the database, read in primary key order',
      input: 'Compare the backup\'s table list and keys (lib/backup.ts) with the tables and primary keys of the public schema.',
      expected: 'The same 17 tables and the same keys; a new table that is not backed up fails this test.',
    },
    {
      id: 'BE-IT-660', req: 'NFR-005', module: 'M22', title: 'a backup of the seeded database loads into an empty database with every row as it was',
      input: 'Back up the seeded local database through the real backup code (the API with the service role), empty every app table, then restore the file.',
      expected: 'The file has every row of every table; after the restore each of the 17 tables has the same rows, compared by value as Postgres compares them (a number inside a history log\'s details may come back as 810 where the database wrote 810.00).',
    },
    {
      id: 'BE-IT-661', req: 'NFR-005', module: 'M22', title: 'after a restore the ID counters and receipt numbers continue and the history log works again',
      input: 'Restore the backup into an empty database, then add a room and take the next receipt number.',
      expected: 'The room gets the next ID after the highest restored one, its history log row is written, the receipt number follows the highest OR- number, and no trigger is left off.',
    },
    {
      id: 'BE-IT-662', req: 'NFR-005', module: 'M22', title: 'restore refuses a database that already has data unless told to replace it',
      input: 'Restore the backup into the seeded database without --replace, then with --replace.',
      expected: 'Without: refused with "already has data", nothing changed. With: every table has the backup\'s rows.',
    },
    {
      id: 'BE-IT-663', req: 'NFR-005', module: 'M22', title: 'restore refuses a broken file and changes nothing',
      input: 'Restore a file with an unknown table ("guests"), then a file where "rooms" is not a list.',
      expected: 'Both refused with the reason; every table is unchanged.',
    },
    {
      id: 'BE-IT-664', req: 'NFR-005', module: 'M22', title: 'restore refuses profiles whose login is not in the database, and names them',
      input: 'Restore a backup with one extra profile (ghost.user) that has no login, with --replace.',
      expected: 'Refused naming ghost.user; every table is unchanged.',
    },
    {
      id: 'BE-IT-665', req: 'NFR-005', module: 'M22', title: 'an older backup without archived_photos restores, and that table is left empty and named',
      input: 'Add a row to archived_photos, then restore with --replace a backup that has no archived_photos list.',
      expected: 'The other 15 tables have the backup\'s rows; archived_photos is empty; the result names it as missing.',
    },
  ];
}

export async function runRestoreTests({ db, local, record }) {
  const service = createClient(local.apiUrl, local.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const check = (ok, what) => { if (!ok) throw new Error(what); };
  const tables = (await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.tablename);
  const sequences = (await db.query(`select sequencename from pg_sequences where schemaname = 'public'`)).rows.map((r) => r.sequencename);
  const seqState = async () => {
    const out = [];
    for (const s of sequences) out.push({ s, ...(await db.query(`select last_value, is_called from public."${s}"`)).rows[0] });
    return out;
  };

  // A copy of every table, taken inside the test's transaction (temporary tables go with the rollback).
  const snapshot = async () => { for (const t of tables) await db.query(`create temp table "snap_${t}" as table public."${t}"`); };
  // Rows compare by value, as Postgres compares them: a number inside a log's JSON comes back from the file as 810
  // where the database wrote 810.00, which is the same value.
  const same = async (only = tables) => {
    const diff = [];
    for (const t of only) {
      const { n } = (await db.query(`select (select count(*) from (table "snap_${t}" except all table public."${t}") d)
        + (select count(*) from (table public."${t}" except all table "snap_${t}") d) as n`)).rows[0];
      if (Number(n)) diff.push(`${t} (${n} rows differ)`);
    }
    check(!diff.length, `different rows in: ${diff.join(', ')}`);
  };
  const count = async (t) => (await db.query(`select count(*)::int as n from public."${t}"`)).rows[0].n;
  const emptyDatabase = () => db.query(`truncate ${tables.filter((t) => !KEPT.includes(t)).map((t) => `public."${t}"`).join(', ')}`);
  const refused = async (fn, words) => {
    try { await fn(); } catch (e) { check(e.message.includes(words), `refused for another reason: ${e.message}`); return; }
    throw new Error(`not refused (expected "${words}")`);
  };
  const isolated = (fn) => async () => {
    const seq = await seqState();
    try { await db.query('begin'); await fn(); }
    finally {
      await db.query('rollback').catch(() => {});
      for (const { s, last_value, is_called } of seq) await db.query(`select setval('public."${s}"', $1, $2)`, [last_value, is_called]);
    }
  };

  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { KEYS, TABLES, dumpTables } = await vite.ssrLoadModule('/lib/backup.ts');
    const { dump, error } = await dumpTables(service);
    if (error) throw new Error(`backup: ${error}`);
    const cases = restoreCases();

    await record(cases[0], async () => {
      check(JSON.stringify([...TABLES].sort()) === JSON.stringify(tables), `backup tables ${[...TABLES].sort()} vs database ${tables}`);
      const keys = (await db.query(
        `select c.conrelid::regclass::text as t, array_agg(a.attname::text order by k.ord) as cols
           from pg_constraint c cross join unnest(c.conkey) with ordinality k(attnum, ord)
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
          where c.contype = 'p' and c.connamespace = 'public'::regnamespace group by 1`)).rows;
      for (const { t, cols } of keys) check(JSON.stringify(KEYS[t.replace(/^public\./, '')]) === JSON.stringify(cols), `${t}: key ${cols} vs backup ${KEYS[t]}`);
    });

    await record(cases[1], isolated(async () => {
      let filled = 0;
      for (const t of tables) {
        const n = await count(t);
        check(dump[t].length === n, `${t}: the file has ${dump[t].length} rows, the database ${n}`);
        if (n) filled++;
      }
      check(filled >= 14, `the seed should fill at least 14 tables, it fills ${filled}`);
      await snapshot();
      await emptyDatabase();
      const { counts, missing } = await restoreBackup(db, dump);
      check(missing.length === 0, `missing: ${missing}`);
      check(counts.activity_logs === dump.activity_logs.length, `activity_logs: ${counts.activity_logs}`);
      await same();
    }));

    await record(cases[2], isolated(async () => {
      await emptyDatabase();
      await restoreBackup(db, dump);
      const off = (await db.query(
        `select count(*)::int as n from pg_trigger g join pg_class c on c.oid = g.tgrelid
          where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and g.tgenabled = 'D'`)).rows[0].n;
      check(off === 0, `${off} triggers left off`);
      const maxRoom = (await db.query(`select max(room_id)::int as m from public.rooms`)).rows[0].m;
      const room = (await db.query(`insert into public.rooms (building_id, room_number, capacity) values (1, 'R-TEST', 4) returning room_id::int`)).rows[0].room_id;
      check(room === maxRoom + 1, `new room ${room}, highest restored ${maxRoom}`);
      const log = (await db.query(`select count(*)::int as n from public.activity_logs where table_name = 'rooms' and record_id = $1`, [String(room)])).rows[0].n;
      check(log === 1, `${log} history log rows for the new room`);
      const highest = (await db.query(`select max(substring(receipt_number from '[0-9]+')::int) as m from public.receipts`)).rows[0].m;
      const next = (await db.query(`select nextval('public.receipt_number_seq')::int as n`)).rows[0].n;
      check(highest > 0 && next === highest + 1, `next receipt ${next}, highest OR- ${highest}`);
    }));

    await record(cases[3], isolated(async () => {
      await snapshot();
      await refused(() => restoreBackup(db, dump), 'already has data');
      await same();
      await db.query(`delete from public.announcements`); // a change the restore must undo
      await restoreBackup(db, dump, { replace: true });
      await same();
    }));

    await record(cases[4], isolated(async () => {
      await snapshot();
      await refused(() => restoreBackup(db, { ...dump, guests: [] }, { replace: true }), 'The database has no table "guests".');
      await refused(() => restoreBackup(db, { ...dump, rooms: { room_id: 1 } }, { replace: true }), '"rooms" is not a list of rows.');
      await same();
    }));

    await record(cases[5], isolated(async () => {
      await snapshot();
      const ghost = { ...dump.profiles[0], id: '00000000-0000-4000-8000-00000000abcd', username: 'ghost.user' };
      await refused(() => restoreBackup(db, { ...dump, profiles: [...dump.profiles, ghost] }, { replace: true }), 'no login in this database: ghost.user.');
      await same();
    }));

    await record(cases[6], isolated(async () => {
      await snapshot();
      await db.query(`insert into public.archived_photos (bucket_id, path, original_bytes, new_bytes) values ('payment-proofs', 'it/old.jpg', 900000, 40000)`);
      const older = Object.fromEntries(Object.entries(dump).filter(([t]) => t !== 'archived_photos'));
      const { missing } = await restoreBackup(db, older, { replace: true });
      check(JSON.stringify(missing) === '["archived_photos"]', `missing: ${JSON.stringify(missing)}`);
      const left = await count('archived_photos');
      check(left === 0, `archived_photos has ${left} rows`);
      await same(tables.filter((t) => t !== 'archived_photos'));
    }));
  } finally {
    await vite.close();
  }
}
