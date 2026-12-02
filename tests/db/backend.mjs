// M21 Part B: back-end integration tests on the real local Supabase database, BE-IT-114 to BE-IT-162. Like every db
// test they run inside the runner's transaction, each rolled back after it. Each case carries its catalog fields
// (requirement, module, input, expected) so tests/catalog/backend.json and the QA report read them from here.
// Groups: 1 schema rules, 3 every callable function, 4 every trigger, 5 billing math, 6 history logs.

export function backendCases(db, { as, denied, eq, ids, MONTH, saveBills, ROOMS, bill, ganna }) {
  const one = async (uid, sql, params = []) => (await as(uid, sql, params)).rows[0];
  const count = async (sql, params = []) => Number((await db.query(sql, params)).rows[0].count);
  const benPays = async (b, amount = 2400) => (await as(ids.ben, `insert into public.payments (bill_id, amount, method, reference_no, proof_path)
    values ($1, $2, 'gcash', '1023', $3) returning payment_id`, [b.bill_id, amount, `${ids.ben}/oct.webp`])).rows[0].payment_id;

  return [
    // ---------------------------------------------------------------- 1. schema rules
    {
      id: 'BE-IT-114', req: 'FR-001', module: 'M2', title: 'a room takes a capacity of 1 to 8 only',
      input: 'Insert rooms with capacity 0, 9 and 8.', expected: 'Capacity 0 and 9 are refused by the database; 8 is saved.',
      fn: async () => {
        await denied('server', `insert into public.rooms (building_id, room_number, capacity) values (1, 'C0', 0)`);
        await denied('server', `insert into public.rooms (building_id, room_number, capacity) values (1, 'C9', 9)`);
        eq((await as('server', `insert into public.rooms (building_id, room_number, capacity) values (1, 'C8', 8)`)).rowCount, 1, 'capacity 8');
      },
    },
    {
      id: 'BE-IT-115', req: 'FR-002', module: 'M2', title: 'room numbers are unique',
      input: 'Insert a second room 101.', expected: 'Refused: room numbers are unique.',
      fn: async () => { await denied('server', `insert into public.rooms (building_id, room_number) values (2, '101')`); },
    },
    {
      id: 'BE-IT-116', req: 'FR-022', module: 'M4', title: 'the due day is 1 to 28 and the rent is above 0',
      input: 'Set due_day 0, 29 and 28; set monthly_rent 0.', expected: 'Due day 0 and 29 and rent 0 are refused; due day 28 is saved.',
      fn: async () => {
        await denied('server', `update public.billing_settings set due_day = 0`);
        await denied('server', `update public.billing_settings set due_day = 29`);
        await denied('server', `update public.billing_settings set monthly_rent = 0`);
        eq((await as('server', `update public.billing_settings set due_day = 28`)).rowCount, 1, 'due day 28');
      },
    },
    {
      id: 'BE-IT-117', req: 'FR-006', module: 'M3', title: 'a tenant has one current room at a time',
      input: 'Give Ben (already in room 101) a second current room.', expected: 'Refused: only one assignment with no end date per tenant.',
      fn: async () => { await denied('server', `insert into public.room_assignments (tenant_id, room_id) values ($1, $2)`, [ids.t_ben, ids.r201]); },
    },
    {
      id: 'BE-IT-118', req: 'FR-023', module: 'M3', title: 'there is one tenant manager at a time',
      input: 'Insert a second manager row (setting_id 2), and the same tenant twice.', expected: 'Both refused: one row, one tenant.',
      fn: async () => {
        await denied('server', `insert into public.tenant_manager (setting_id, tenant_id) values (2, $1)`, [ids.t_ben]);
        await denied('server', `insert into public.tenant_manager (setting_id, tenant_id) values (2, $1)`, [ids.t_anna]);
      },
    },
    {
      id: 'BE-IT-119', req: 'FR-019', module: 'M5', title: 'utility bill meter rules',
      input: 'Insert a room meter with no room, a rest house meter with a room, an amount of 0, a month not on the 1st, and the same meter twice in a month.',
      expected: 'All five are refused; one room meter per room per month is saved.',
      fn: async () => {
        const row = (type, room, amount, month) => as('server', `insert into public.utility_bills (billing_month, meter_type, room_id, amount, photo_path, entered_by)
          values ($1, $2, $3, $4, 'x.jpg', $5)`, [month, type, room, amount, ids.owner]);
        for (const [type, room, amount, month] of [['room', null, 100, MONTH], ['rest_house', ids.r101, 100, MONTH], ['room', ids.r101, 0, MONTH], ['room', ids.r101, 100, '2026-10-15']]) {
          let refused = false;
          try { await row(type, room, amount, month); } catch { refused = true; }
          eq(refused, true, `${type} ${room} ${amount} ${month}`);
        }
        eq((await row('room', ids.r101, 100, MONTH)).rowCount, 1, 'one room meter');
        let twice = false;
        try { await row('room', ids.r101, 200, MONTH); } catch { twice = true; }
        eq(twice, true, 'the same meter twice in a month');
      },
    },
    {
      id: 'BE-IT-120', req: 'FR-010', module: 'M12', title: 'a GCash payment needs a proof and a reference, and an amount above 0',
      input: 'Insert a GCash payment with no proof, one with no reference, a payment of 0, and a cash payment with no proof.',
      expected: 'The first three are refused; the cash payment is saved.',
      fn: async () => {
        const b = await ganna();
        const pay = (method, amount, ref, proof) => as('server', `insert into public.payments (bill_id, amount, method, reference_no, proof_path) values ($1, $2, $3, $4, $5)`, [b.bill_id, amount, method, ref, proof]);
        for (const args of [['gcash', 100, '1', null], ['gcash', 100, null, 'x/p.webp'], ['cash', 0, null, null]]) {
          let refused = false;
          try { await pay(...args); } catch { refused = true; }
          eq(refused, true, args.join(' '));
        }
        eq((await pay('cash', 100, null, null)).rowCount, 1, 'cash with no proof');
      },
    },
    {
      id: 'BE-IT-121', req: 'FR-012', module: 'M13', title: 'a concern needs a subject of 1 to 150 letters and details; a message 1 to 2000',
      input: 'Insert a concern with an empty subject, a 151-letter subject, empty details, and a message of 2001 letters.',
      expected: 'All four are refused; a normal concern is saved.',
      fn: async () => {
        for (const [subject, details] of [['', 'x'], ['x'.repeat(151), 'x'], ['Leak', '']]) {
          let refused = false;
          try { await as('server', `insert into public.concerns (tenant_id, subject, details) values ($1, $2, $3)`, [ids.t_ben, subject, details]); } catch { refused = true; }
          eq(refused, true, `subject ${subject.length}, details ${details.length}`);
        }
        const c = await one('server', `insert into public.concerns (tenant_id, subject, details) values ($1, 'Leak', 'The sink leaks.') returning concern_id`, [ids.t_ben]);
        await denied('server', `insert into public.concern_messages (concern_id, body) values ($1, $2)`, [c.concern_id, 'x'.repeat(2001)]);
      },
    },

    // ---------------------------------------------------------------- 3. every callable function
    {
      id: 'BE-IT-122', req: 'FR-019', module: 'M5', title: 'save_utility_bills: the manager saves, a tenant is refused, a missing photo is refused',
      input: 'save_utility_bills for October as Anna (manager), as Ben, and as Anna with no rest house photo.',
      expected: 'Anna: 3 bills in the split. Ben: refused. No photo: refused.',
      fn: async () => {
        eq((await saveBills(ids.anna, ROOMS())).rows[0].n, 3, 'manager');
        await denied(ids.ben, `select public.save_utility_bills($1, 900, 'r.jpg', '[]')`, [MONTH]);
        await denied(ids.anna, `select public.save_utility_bills($1, 900, '', '[]')`, [MONTH]);
      },
    },
    {
      id: 'BE-IT-123', req: 'FR-027', module: 'M18', title: 'generate_monthly_bills: the owner runs it for any day of the month, a tenant is refused',
      input: 'generate_monthly_bills(2026-10-15) as the owner, then as Ben.',
      expected: 'The owner makes 3 bills dated 2026-10-01 (the month, not the day). Ben: refused.',
      fn: async () => {
        eq((await one(ids.owner, `select public.generate_monthly_bills('2026-10-15') as n`)).n, 3, 'bills');
        eq(await count(`select count(*) from public.monthly_bills where billing_month = '2026-10-01'`), 3, 'on the 1st');
        await denied(ids.ben, `select public.generate_monthly_bills('2026-10-15')`);
      },
    },
    {
      id: 'BE-IT-124', req: 'FR-011', module: 'M6', title: 'verify_payment approve: a receipt, a paid bill; a tenant, a non-pending or unknown payment is refused',
      input: 'Ben sends ₱2,400 by GCash; the owner approves it; then Ben tries, the owner approves it again, and the owner approves payment 999999.',
      expected: 'Receipt OR-000001, bill Paid. Ben: refused. Second approval: refused. Unknown payment: refused.',
      fn: async () => {
        const p = await benPays(await ganna());
        await denied(ids.ben, `select * from public.verify_payment($1, true)`, [p]);
        const r = await one(ids.owner, `select * from public.verify_payment($1, true)`, [p]);
        eq(r.receipt_number, 'OR-000001', 'receipt'); eq((await bill('ben')).status, 'paid', 'bill');
        await denied(ids.owner, `select * from public.verify_payment($1, true)`, [p]);
        await denied(ids.owner, `select * from public.verify_payment(999999, true)`);
      },
    },
    {
      id: 'BE-IT-125', req: 'FR-011', module: 'M6', title: 'verify_payment reject: the payment is rejected, the bill is unpaid again, no receipt',
      input: 'Ben sends a GCash proof; the owner rejects it.', expected: 'Payment Rejected, bill Unpaid, 0 receipts.',
      fn: async () => {
        const p = await benPays(await ganna());
        const r = await one(ids.owner, `select * from public.verify_payment($1, false)`, [p]);
        eq(r.payment_status, 'rejected', 'payment'); eq(r.receipt_number, null, 'no receipt');
        eq((await bill('ben')).status, 'unpaid', 'bill'); eq(await count(`select count(*) from public.receipts`), 0, 'receipts');
      },
    },
    {
      id: 'BE-IT-126', req: 'FR-029', module: 'M6', title: 'record_payment: paid with a receipt; a tenant, 0, above the balance or a future date is refused',
      input: 'The owner records ₱2,400 cash for Ben; then Ben records; then 0, ₱99,999 and a date next year.',
      expected: 'Paid, OR-000001. Ben, 0, above the balance and the future date: all refused.',
      fn: async () => {
        const b = await ganna();
        await denied(ids.ben, `select * from public.record_payment($1, 100, '2026-10-20', 'cash')`, [b.bill_id]);
        await denied(ids.owner, `select * from public.record_payment($1, 0, '2026-10-20', 'cash')`, [b.bill_id]);
        await denied(ids.owner, `select * from public.record_payment($1, 99999, '2026-10-20', 'cash')`, [b.bill_id]);
        await denied(ids.owner, `select * from public.record_payment($1, 100, '2027-12-31', 'cash')`, [b.bill_id]);
        const r = await one(ids.owner, `select * from public.record_payment($1, 2400, '2026-10-20', 'cash')`, [b.bill_id]);
        eq(`${r.receipt_number} ${r.bill_status}`, 'OR-000001 paid', 'recorded');
      },
    },
    {
      id: 'BE-IT-127', req: 'FR-009', module: 'M6', title: 'refresh_overdue: only unpaid bills past the due date; a signed-out visitor is refused',
      input: 'October bills due Oct 5. refresh_overdue on Oct 5, then Oct 6; then as a visitor.',
      expected: 'Oct 5: 0 bills. Oct 6: 3 bills Overdue. Visitor: refused.',
      fn: async () => {
        await ganna();
        eq((await one(ids.owner, `select public.refresh_overdue('2026-10-05') as n`)).n, 0, 'on the due day');
        eq((await one(ids.owner, `select public.refresh_overdue('2026-10-06') as n`)).n, 3, 'after');
        await denied(null, `select public.refresh_overdue('2026-10-06')`);
      },
    },
    {
      id: 'BE-IT-128', req: 'FR-017', module: 'M9', title: 'storage_usage: the owner gets the space used; a tenant is refused',
      input: 'storage_usage() as the owner and as Ben.', expected: 'Owner: database and storage bytes with the free plan limits. Ben: refused.',
      fn: async () => {
        const u = (await one(ids.owner, `select public.storage_usage() as u`)).u;
        eq(['database_bytes', 'database_limit', 'storage_bytes', 'storage_limit', 'buckets'].every((k) => k in u), true, 'keys');
        eq(u.database_limit, 500 * 1024 * 1024, 'database limit');
        await denied(ids.ben, `select public.storage_usage()`);
      },
    },
    {
      id: 'BE-IT-129', req: 'FR-026', module: 'M6', title: 'proof_files: the owner lists a month\'s proofs with clear file names; a tenant is refused',
      input: 'Ben sends a proof for October. proof_files(October) and proof_files(September) as the owner, then as Ben.',
      expected: 'October: 1 file named 2026-10_Room-101_BEN_payment-<id>.webp. September: 0. Ben: refused.',
      fn: async () => {
        const p = await benPays(await ganna());
        const files = (await as(ids.owner, `select * from public.proof_files($1)`, [MONTH])).rows;
        eq(files.length, 1, 'one'); eq(files[0].file_name, `2026-10_Room-101_BEN_payment-${p}.webp`, 'name');
        eq((await as(ids.owner, `select * from public.proof_files('2026-09-01')`)).rowCount, 0, 'september');
        await denied(ids.ben, `select * from public.proof_files($1)`, [MONTH]);
      },
    },
    {
      id: 'BE-IT-130', req: 'FR-031', module: 'M11', title: 'change_username: the server changes it; an app user, a bad or a taken username is refused',
      input: 'change_username(Ben, "ben.new") as the server; then as Ben; then "Bad Name" and "anna".',
      expected: 'Server: Ben is ben.new. Ben himself: refused. Bad format and taken: refused.',
      fn: async () => {
        await as('server', `select public.change_username($1, 'ben.new')`, [ids.ben]);
        eq((await db.query(`select username from public.profiles where id = $1`, [ids.ben])).rows[0].username, 'ben.new', 'changed');
        await denied(ids.ben, `select public.change_username($1, 'ben.other')`, [ids.ben]);
        await denied('server', `select public.change_username($1, 'Bad Name')`, [ids.ben]);
        await denied('server', `select public.change_username($1, 'anna')`, [ids.ben]);
      },
    },
    {
      id: 'BE-IT-131', req: 'FR-020', module: 'M5', title: 'room_occupancy: counts per room for any signed-in user; a visitor is refused',
      input: 'room_occupancy() as Carl, then as a visitor.', expected: 'Room 101: 2, room 201: 1, other rooms: 0. Visitor: refused.',
      fn: async () => {
        const r = Object.fromEntries((await as(ids.carl, `select room_id, active_tenants from public.room_occupancy()`)).rows.map((x) => [String(x.room_id), x.active_tenants]));
        eq(`${r[ids.r101]} ${r[ids.r201]} ${r[ids.r102]}`, '2 1 0', 'counts');
        await denied(null, `select * from public.room_occupancy()`);
      },
    },
    {
      id: 'BE-IT-132', req: 'FR-021', module: 'M10', title: 'manager_name: the manager\'s name only; none after the manager leaves; a visitor is refused',
      input: 'manager_name() as Carl; again after Anna is marked inactive; as a visitor.', expected: 'ANNA; then empty; visitor refused.',
      fn: async () => {
        eq((await one(ids.carl, `select public.manager_name() as n`)).n, 'ANNA', 'name');
        await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_anna]);
        eq((await one(ids.carl, `select public.manager_name() as n`)).n, null, 'none');
        await denied(null, `select public.manager_name()`);
      },
    },
    {
      id: 'BE-IT-133', req: 'FR-032', module: 'M11', title: 'my_roommates: the others in my room only; nothing without a room; a visitor is refused',
      input: 'my_roommates() as Ben, as Dina (no room), as a visitor.', expected: 'Ben: ANNA only. Dina: none. Visitor: refused.',
      fn: async () => {
        eq((await as(ids.ben, `select full_name from public.my_roommates()`)).rows.map((r) => r.full_name).join(), 'ANNA', 'ben');
        eq((await as(ids.dina, `select * from public.my_roommates()`)).rowCount, 0, 'dina');
        await denied(null, `select * from public.my_roommates()`);
      },
    },
    {
      id: 'BE-IT-134', req: 'FR-024', module: 'M12', title: 'utility_entered: who entered the month and when; nothing for an empty month; a visitor is refused',
      input: 'Anna saves October. utility_entered(October) and (November) as Carl; October as a visitor.', expected: 'October: ANNA with a time. November: none. Visitor: refused.',
      fn: async () => {
        await ganna();
        eq((await one(ids.carl, `select * from public.utility_entered($1)`, [MONTH])).entered_by, 'ANNA', 'october');
        eq((await as(ids.carl, `select * from public.utility_entered('2026-11-01')`)).rowCount, 0, 'november');
        await denied(null, `select * from public.utility_entered($1)`, [MONTH]);
      },
    },
    {
      id: 'BE-IT-135', req: 'FR-027', module: 'M18', title: 'bills_kept: rooms with paid or pending bills; empty when none; a tenant is refused',
      input: 'October bills, no payments: bills_kept as the owner. Ben sends a proof: again. Then as Ben.', expected: 'No rows; then room 101: 1. Ben: refused.',
      fn: async () => {
        const b = await ganna();
        eq((await as(ids.owner, `select * from public.bills_kept($1)`, [MONTH])).rowCount, 0, 'none');
        await benPays(b);
        eq((await as(ids.owner, `select room_number, kept from public.bills_kept($1)`, [MONTH])).rows.map((r) => `${r.room_number}:${r.kept}`).join(), '101:1', 'kept');
        await denied(ids.ben, `select * from public.bills_kept($1)`, [MONTH]);
      },
    },
    {
      id: 'BE-IT-136', req: 'FR-027', module: 'M18', title: 'month_split: the split per room; empty for a month with no bills; a visitor is refused',
      input: 'month_split(October) after the bills, month_split(December), and as a visitor.', expected: 'Room 101: 2, room 201: 1. December: none. Visitor: refused.',
      fn: async () => {
        await ganna();
        const s = Object.fromEntries((await as(ids.ben, `select room_id, tenants from public.month_split($1)`, [MONTH])).rows.map((r) => [String(r.room_id), r.tenants]));
        eq(`${s[ids.r101]} ${s[ids.r201]}`, '2 1', 'split');
        eq((await as(ids.ben, `select * from public.month_split('2026-12-01')`)).rowCount, 0, 'december');
        await denied(null, `select * from public.month_split($1)`, [MONTH]);
      },
    },
    {
      id: 'BE-IT-137', req: 'FR-030', module: 'M7', title: 'owner_name: the owner\'s name for any signed-in user; a visitor is refused',
      input: 'owner_name() as Ben, then as a visitor.', expected: 'The owner\'s sign-up name (owner here); visitor refused.',
      fn: async () => {
        eq((await one(ids.ben, `select public.owner_name() as n`)).n, 'owner', 'name');
        await denied(null, `select public.owner_name()`);
      },
    },
    {
      id: 'BE-IT-138', req: 'FR-025', module: 'M14', title: 'log_actors: the people in my own logs; a visitor is refused',
      input: 'The owner edits Ben\'s record. log_actors() as Ben, as Carl, as a visitor.', expected: 'Ben sees owner; Carl does not; visitor refused.',
      fn: async () => {
        await as(ids.owner, `update public.tenants set email = 'ben@x.ph' where tenant_id = $1`, [ids.t_ben]);
        eq((await as(ids.ben, `select username from public.log_actors()`)).rows.some((r) => r.username === 'owner'), true, 'ben');
        eq((await as(ids.carl, `select username from public.log_actors()`)).rows.some((r) => r.username === 'owner'), false, 'carl');
        await denied(null, `select * from public.log_actors()`);
      },
    },
    {
      id: 'BE-IT-139', req: 'FR-037', module: 'M27', title: 'assign_registered_tenant: the owner gives a waiting tenant a room; a tenant who has a room, an inactive tenant or a full room is refused',
      input: 'Carl leaves his room; the owner assigns Carl to 201; again; Dina marked inactive is assigned; a room of capacity 1 that is taken.',
      expected: 'Carl: a current room 201. Again: "This tenant already has a room". Dina: "Only an active tenant can be given a room". Full room: refused.',
      fn: async () => {
        await db.query(`update public.room_assignments set date_ended = date_started where tenant_id = $1 and date_ended is null`, [ids.t_carl]);
        await as(ids.owner, `select public.assign_registered_tenant($1, $2, '2026-10-20')`, [ids.t_carl, ids.r202]);
        eq(await count(`select count(*) from public.room_assignments where tenant_id = $1 and room_id = $2 and date_ended is null`, [ids.t_carl, ids.r202]), 1, 'room');
        const again = await denied(ids.owner, `select public.assign_registered_tenant($1, $2, '2026-10-20')`, [ids.t_carl, ids.r203]);
        eq(/already has a room/.test(again.message), true, `again: ${again.message}`);
        await db.query(`update public.room_assignments set date_ended = date_started where tenant_id = $1 and date_ended is null`, [ids.t_dina]);
        await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_dina]);
        const gone = await denied(ids.owner, `select public.assign_registered_tenant($1, $2, '2026-10-20')`, [ids.t_dina, ids.r203]);
        eq(/Only an active tenant/.test(gone.message), true, `inactive: ${gone.message}`);
        // Room 101 keeps Ben; with capacity 1 it is full once Anna leaves it.
        await db.query(`update public.room_assignments set date_ended = date_started where tenant_id = $1 and date_ended is null`, [ids.t_anna]);
        await db.query(`update public.rooms set capacity = 1 where room_id = $1`, [ids.r101]);
        await denied(ids.owner, `select public.assign_registered_tenant($1, $2, '2026-10-20')`, [ids.t_anna, ids.r101]);
      },
    },
    {
      id: 'BE-IT-140', req: 'FR-006', module: 'M3', title: 'move_tenant: the old stay ends the day before, the new one starts; a tenant or an inactive tenant is refused',
      input: 'move_tenant(Ben, room 201, 2026-10-20) as the owner; as Ben; for Dina after she is marked inactive.', expected: 'Room 101 ends 2026-10-19, room 201 starts 2026-10-20. Ben: refused. Inactive: refused.',
      fn: async () => {
        // The suite seeds Ben's stay as starting today; start it in January, as a real tenant's would.
        await db.query(`update public.room_assignments set date_started = '2026-01-01' where tenant_id = $1`, [ids.t_ben]);
        await as(ids.owner, `select public.move_tenant($1, $2, '2026-10-20')`, [ids.t_ben, ids.r201]);
        const stays = (await db.query(`select room_id, date_started::text, date_ended::text from public.room_assignments where tenant_id = $1 order by date_started`, [ids.t_ben])).rows;
        eq(stays.at(-1).room_id, ids.r201, 'new room'); eq(stays.at(-1).date_ended, null, 'current');
        eq(stays.find((s) => String(s.room_id) === String(ids.r101)).date_ended, '2026-10-19', 'old ends');
        await denied(ids.ben, `select public.move_tenant($1, $2, '2026-10-21')`, [ids.t_ben, ids.r101]);
        await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_dina]);
        await denied(ids.owner, `select public.move_tenant($1, $2, '2026-10-21')`, [ids.t_dina, ids.r101]);
      },
    },
    {
      id: 'BE-IT-141', req: 'FR-003', module: 'M2', title: 'room_occupants: active tenants now, leaving out one assignment',
      input: 'room_occupants(room 101) and with Ben\'s assignment left out; then with Anna inactive.', expected: '2, then 1, then 1.',
      fn: async () => {
        eq((await one(ids.carl, `select public.room_occupants($1) as n`, [ids.r101])).n, 2, 'now');
        const a = (await db.query(`select assignment_id from public.room_assignments where tenant_id = $1`, [ids.t_ben])).rows[0].assignment_id;
        eq((await one(ids.carl, `select public.room_occupants($1, $2) as n`, [ids.r101, a])).n, 1, 'except');
        await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_anna]);
        eq((await one(ids.carl, `select public.room_occupants($1) as n`, [ids.r101])).n, 1, 'inactive left out');
      },
    },
    {
      id: 'BE-IT-142', req: 'NFR-006', module: 'M16', title: 'photos_due_for_shrink: old photos not yet shrunk, for the server only',
      input: 'A proof from 13 months ago and one archived already; list as the server, then as the owner.', expected: 'Server: the old, not archived proof only. Owner: refused.',
      fn: async () => {
        const b = await ganna();
        const ins = (path) => db.query(`insert into public.payments (bill_id, amount, method, reference_no, proof_path, created_at) values ($1, 10, 'gcash', '1', $2, now() - interval '13 months')`, [b.bill_id, path]);
        await ins('x/old.webp'); await ins('x/done.webp');
        await db.query(`insert into public.archived_photos (bucket_id, path) values ('proofs', 'x/done.webp')`);
        eq((await as('server', `select path from public.photos_due_for_shrink(12)`)).rows.map((r) => r.path).join(), 'x/old.webp', 'due');
        await denied(ids.owner, `select * from public.photos_due_for_shrink(12)`);
      },
    },
    {
      id: 'BE-IT-143', req: 'NFR-003', module: 'M1', title: 'is_admin, is_manager and my_tenant_id answer for the caller only',
      input: 'Ask each as the owner, Anna (manager), Ben and a visitor.', expected: 'Owner: admin, no tenant. Anna: manager. Ben: neither, his tenant id. Visitor: no, no, none.',
      fn: async () => {
        const who = async (uid) => one(uid, `select public.is_admin() a, public.is_manager() m, public.my_tenant_id() t`);
        const o = await who(ids.owner); eq(`${o.a} ${o.m} ${o.t}`, 'true false null', 'owner');
        const a = await who(ids.anna); eq(`${a.a} ${a.m}`, 'false true', 'anna');
        const b = await who(ids.ben); eq(`${b.a} ${b.m} ${b.t}`, `false false ${ids.t_ben}`, 'ben');
        const v = await who(null); eq(`${v.a} ${v.m} ${v.t}`, 'false false null', 'visitor');
      },
    },

    // ---------------------------------------------------------------- 4. every trigger
    {
      id: 'BE-IT-144', req: 'FR-005', module: 'M1', title: 'handle_new_user: a self-registered login becomes a tenant with a tenant record',
      input: 'Sign up nina.cruz@santosbh.local with full name and contact, and a role "admin" in the sign-up data.',
      expected: 'Profile nina.cruz, role tenant (the sign-up data cannot make an admin), a tenant record Nina Cruz.',
      fn: async () => {
        const u = (await db.query(`insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'Nina.Cruz@santosbh.local', $1) returning id`,
          [{ full_name: 'Nina Cruz', contact_number: '0917 1', role: 'admin' }])).rows[0].id;
        const p = (await db.query(`select username, role from public.profiles where id = $1`, [u])).rows[0];
        eq(`${p.username} ${p.role}`, 'nina.cruz tenant', 'profile');
        eq((await db.query(`select full_name from public.tenants where user_id = $1`, [u])).rows[0].full_name, 'Nina Cruz', 'tenant');
      },
    },
    {
      id: 'BE-IT-145', req: 'FR-005', module: 'M3', title: 'link_owner_created_login: a login whose tenant id arrives later links to the owner\'s record',
      input: 'Create a login with no app_metadata (the trigger makes an empty tenant), then set app_metadata.tenant_id to the FE record.',
      expected: 'FE\'s record gets the login; the empty record is removed; still one record per login.',
      fn: async () => {
        const u = (await db.query(`insert into auth.users (id, email) values (gen_random_uuid(), 'fe.later@santosbh.local') returning id`)).rows[0].id;
        eq(await count(`select count(*) from public.tenants where user_id = $1`, [u]), 1, 'empty record made');
        await db.query(`update auth.users set raw_app_meta_data = $2 where id = $1`, [u, { tenant_id: ids.t_fe }]);
        eq((await db.query(`select tenant_id from public.tenants where user_id = $1`, [u])).rows.map((r) => String(r.tenant_id)).join(), String(ids.t_fe), 'linked');
      },
    },
    {
      id: 'BE-IT-146', req: 'FR-018', module: 'M11', title: 'guard_tenant_update: a tenant edits contact details and own photo only',
      input: 'Ben sets his contact number, his status, his login, and a photo outside his folder.', expected: 'Contact: saved. Status, login and the outside photo: refused.',
      fn: async () => {
        eq((await as(ids.ben, `update public.tenants set contact_number = '0917 9' where tenant_id = $1`, [ids.t_ben])).rowCount, 1, 'contact');
        await denied(ids.ben, `update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_ben]);
        await denied(ids.ben, `update public.tenants set user_id = null where tenant_id = $1`, [ids.t_ben]);
        await denied(ids.ben, `update public.tenants set photo_path = $2 where tenant_id = $1`, [ids.t_ben, `${ids.carl}/p.webp`]);
        eq((await as(ids.ben, `update public.tenants set photo_path = $2 where tenant_id = $1`, [ids.t_ben, `${ids.ben}/p.webp`])).rowCount, 1, 'own photo');
      },
    },
    {
      id: 'BE-IT-147', req: 'FR-023', module: 'M3', title: 'on_tenant_inactive and end_room_on_inactive: marking inactive ends the role, the login and the room',
      input: 'The owner marks Anna (manager, room 101) inactive.', expected: 'No manager, Anna\'s account inactive, her room 101 stay ended today.',
      fn: async () => {
        await as(ids.owner, `update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_anna]);
        eq(await count(`select count(*) from public.tenant_manager`), 0, 'manager');
        eq((await db.query(`select status from public.profiles where id = $1`, [ids.anna])).rows[0].status, 'inactive', 'account');
        eq(await count(`select count(*) from public.room_assignments where tenant_id = $1 and date_ended is null`, [ids.t_anna]), 0, 'room');
      },
    },
    {
      id: 'BE-IT-148', req: 'FR-009', module: 'M6', title: 'on_payment_submitted: a proof turns an unpaid or overdue bill pending',
      input: 'Ben\'s bill is overdue; Ben sends a GCash proof.', expected: 'The bill is Pending.',
      fn: async () => {
        const b = await ganna();
        await db.query(`update public.monthly_bills set status = 'overdue' where bill_id = $1`, [b.bill_id]);
        await benPays(b);
        eq((await bill('ben')).status, 'pending', 'pending');
      },
    },
    {
      id: 'BE-IT-149', req: 'FR-025', module: 'M14', title: 'log_change writes a row for every logged table',
      input: 'Change one row in each logged table: rooms, tenants, room_assignments, billing_settings, tenant_manager, utility_bills, monthly_bills, payments, receipts, concerns, concern_messages, announcements.',
      expected: 'Each of the 12 tables has at least one history row.',
      fn: async () => {
        const b = await ganna();
        const p = await benPays(b);
        await as(ids.owner, `select * from public.verify_payment($1, true)`, [p]);
        await as(ids.owner, `update public.rooms set capacity = 7 where room_id = $1`, [ids.r102]);
        await as(ids.owner, `update public.billing_settings set due_day = 6`);
        await as(ids.owner, `update public.tenant_manager set tenant_id = $1`, [ids.t_ben]);
        await as(ids.ben, `insert into public.concerns (tenant_id, subject, details) values ($1, 'Leak', 'Sink')`, [ids.t_ben]);
        await as(ids.owner, `insert into public.announcements (title, message) values ('Note', 'Hello')`);
        const logged = (await db.query(`select distinct table_name from public.activity_logs`)).rows.map((r) => r.table_name);
        for (const t of ['rooms', 'tenants', 'room_assignments', 'billing_settings', 'tenant_manager', 'utility_bills', 'monthly_bills', 'payments', 'receipts', 'concerns', 'concern_messages', 'announcements']) {
          eq(logged.includes(t), true, t);
        }
      },
    },
    {
      id: 'BE-IT-150', req: 'FR-001', module: 'M3', title: 'room rules: no tenant into a full or inactive room; no deactivating a room with tenants; capacity not below its tenants',
      input: 'Room 203 at capacity 1 with one tenant: add another; deactivate room 101 (2 tenants); set room 101 capacity 1; deactivate empty room 202 and give it a tenant.',
      expected: 'All four refused; deactivating the empty room is allowed.',
      fn: async () => {
        await db.query(`update public.rooms set capacity = 1 where room_id = $1`, [ids.r203]);
        await db.query(`insert into public.room_assignments (tenant_id, room_id) values ($1, $2)`, [ids.t_dina, ids.r203]);
        await denied(ids.owner, `insert into public.room_assignments (tenant_id, room_id) values ($1, $2)`, [ids.t_fe, ids.r203]);
        await denied(ids.owner, `update public.rooms set status = 'inactive' where room_id = $1`, [ids.r101]);
        await denied(ids.owner, `update public.rooms set capacity = 1 where room_id = $1`, [ids.r101]);
        eq((await as(ids.owner, `update public.rooms set status = 'inactive' where room_id = $1`, [ids.r202])).rowCount, 1, 'empty room');
        await denied(ids.owner, `insert into public.room_assignments (tenant_id, room_id) values ($1, $2)`, [ids.t_fe, ids.r202]);
      },
    },
    {
      id: 'BE-IT-151', req: 'FR-014', module: 'M8', title: 'announcement_dates: publishing sets the posted date, a draft has none, text is trimmed',
      input: 'Insert "  Rules  " as a draft, publish it, set it back to draft.', expected: 'Draft: no date, title "Rules". Published: a date. Back to draft: no date.',
      fn: async () => {
        const a = await one(ids.owner, `insert into public.announcements (title, message) values ('  Rules  ', ' Be quiet ') returning announcement_id, title, published_at`);
        eq(`${a.title} ${a.published_at}`, 'Rules null', 'draft');
        await as(ids.owner, `update public.announcements set status = 'published' where announcement_id = $1`, [a.announcement_id]);
        eq((await db.query(`select published_at from public.announcements where announcement_id = $1`, [a.announcement_id])).rows[0].published_at !== null, true, 'posted');
        await as(ids.owner, `update public.announcements set status = 'draft' where announcement_id = $1`, [a.announcement_id]);
        eq((await db.query(`select published_at from public.announcements where announcement_id = $1`, [a.announcement_id])).rows[0].published_at, null, 'cleared');
      },
    },
    {
      id: 'BE-IT-152', req: 'FR-027', module: 'M18', title: 'bill_joiner: a tenant given a room after the bills exist gets a rent-only bill at once',
      input: 'October bills exist; the owner gives Dina room 201 from 2026-10-20.', expected: 'Dina has an October bill: rent 1,500, no shares, outside the split.',
      fn: async () => {
        await ganna();
        await as(ids.owner, `insert into public.room_assignments (tenant_id, room_id, date_started) values ($1, $2, '2026-10-20')`, [ids.t_dina, ids.r201]);
        const d = await bill('dina');
        eq(`${d.rent_share} ${d.electric_share} ${d.water_share} ${d.in_split}`, '1500.00 0.00 0.00 false', 'joiner');
      },
    },
    {
      id: 'BE-IT-153', req: 'FR-030', module: 'M7', title: 'concern triggers: the first message, who wrote it, and the owner\'s reply as the response',
      input: 'Ben submits a concern; Ben adds a message pretending to be the owner; the owner replies.',
      expected: 'First message = the details. Ben\'s message is saved as his (not the owner\'s). The owner\'s reply fills admin_response and responded_at.',
      fn: async () => {
        const c = (await one(ids.ben, `insert into public.concerns (tenant_id, subject, details) values ($1, 'Leak', 'The sink leaks.') returning concern_id`, [ids.t_ben])).concern_id;
        await as(ids.ben, `insert into public.concern_messages (concern_id, body, from_owner, author_id) values ($1, 'Fake', true, $2)`, [c, ids.owner]);
        const msgs = (await db.query(`select body, from_owner, author_id from public.concern_messages where concern_id = $1 order by message_id`, [c])).rows;
        eq(msgs[0].body, 'The sink leaks.', 'first'); eq(`${msgs[1].from_owner} ${msgs[1].author_id}`, `false ${ids.ben}`, 'not the owner');
        await as(ids.owner, `insert into public.concern_messages (concern_id, body) values ($1, 'Fixed today.')`, [c]);
        const k = (await db.query(`select admin_response, responded_at from public.concerns where concern_id = $1`, [c])).rows[0];
        eq(`${k.admin_response} ${k.responded_at !== null}`, 'Fixed today. true', 'response');
      },
    },

    // ---------------------------------------------------------------- 5. billing math end to end
    {
      id: 'BE-IT-154', req: 'FR-021', module: 'M5', title: 'every bill total is rent plus electric share plus water share',
      input: 'Save October: room 101 ₱1,200 (2 tenants), room 201 ₱600 (1), rest house ₱900 (3).', expected: 'Anna and Ben 1,500 + 600 + 300 = 2,400; Carl 1,500 + 600 + 300 = 2,400; every total equals its parts.',
      fn: async () => {
        await ganna();
        const rows = (await db.query(`select rent_share + electric_share + water_share = total_amount ok, total_amount from public.monthly_bills where billing_month = $1`, [MONTH])).rows;
        eq(rows.length, 3, 'bills'); eq(rows.every((r) => r.ok), true, 'parts'); eq(rows.map((r) => r.total_amount).join(), '2400.00,2400.00,2400.00', 'totals');
      },
    },
    {
      id: 'BE-IT-155', req: 'FR-020', module: 'M18', title: 'an uneven split rounds to the centavo and still adds up to the bill',
      input: 'Room 101 with 3 tenants and a ₱1,000 bill; rest house ₱1,000 over 4 tenants is even, ₱1,001 is not.',
      expected: 'Room 101: 333.34, 333.33, 333.33 (= 1,000.00). Water over 4: shares add up to 1,001.00.',
      fn: async () => {
        await db.query(`insert into public.room_assignments (tenant_id, room_id) values ($1, $2)`, [ids.t_dina, ids.r101]);
        await as(ids.anna, `select public.save_utility_bills($1, 1001, 'r.jpg', $2::jsonb)`, [MONTH, JSON.stringify([{ room_id: ids.r101, amount: 1000, photo_path: 'a.jpg' }])]);
        const room = (await db.query(`select electric_share from public.monthly_bills where billing_month = $1 and room_id = $2 order by tenant_id`, [MONTH, ids.r101])).rows.map((r) => r.electric_share);
        eq(room.join(' '), '333.34 333.33 333.33', 'room');
        const water = (await db.query(`select sum(water_share) s from public.monthly_bills where billing_month = $1`, [MONTH])).rows[0].s;
        eq(water, '1001.00', 'water adds up');
      },
    },
    {
      id: 'BE-IT-156', req: 'FR-027', module: 'M18', title: 'after a joiner, a leaver and a mover, the month\'s shares still follow the snapshot',
      input: 'October saved; Dina joins room 101, Carl is marked inactive, Ben moves to room 201; the manager saves again.',
      expected: 'Anna and Ben still split room 101 by 2 (600 each), Carl keeps room 201 by 1 (600), Dina pays rent only.',
      fn: async () => {
        await ganna();
        await as(ids.owner, `insert into public.room_assignments (tenant_id, room_id, date_started) values ($1, $2, '2026-10-20')`, [ids.t_dina, ids.r101]);
        await as(ids.owner, `update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_carl]);
        await as(ids.owner, `select public.move_tenant($1, $2, '2026-10-21')`, [ids.t_ben, ids.r201]);
        await saveBills(ids.anna, ROOMS());
        eq(`${(await bill('anna')).electric_share} ${(await bill('ben')).electric_share} ${(await bill('carl')).electric_share} ${(await bill('dina')).electric_share}`,
          '600.00 600.00 600.00 0.00', 'shares');
        eq(`${(await bill('ben')).room_id}`, `${ids.r101}`, 'ben stays on room 101 for October');
      },
    },
    {
      id: 'BE-IT-157', req: 'FR-009', module: 'M6', title: 'a bill turns overdue only after its due date, and a paid bill never does',
      input: 'Due day 10. Carl pays in cash. refresh_overdue on Oct 10, then Oct 11.', expected: 'Oct 10: none. Oct 11: Anna and Ben Overdue, Carl stays Paid.',
      fn: async () => {
        await db.query(`update public.billing_settings set due_day = 10`);
        await ganna();
        await as(ids.owner, `select * from public.record_payment($1, 2400, '2026-10-09', 'cash')`, [(await bill('carl')).bill_id]);
        eq((await one(ids.owner, `select public.refresh_overdue('2026-10-10') n`)).n, 0, 'due day');
        eq((await one(ids.owner, `select public.refresh_overdue('2026-10-11') n`)).n, 2, 'after');
        eq(`${(await bill('ben')).status} ${(await bill('carl')).status}`, 'overdue paid', 'statuses');
      },
    },
    {
      id: 'BE-IT-158', req: 'FR-011', module: 'M6', title: 'receipt numbers go OR-000001 upward with no gaps, even around a rejection',
      input: 'Approve Anna\'s payment, reject Ben\'s, approve Carl\'s, then record a cash payment for Ben.', expected: 'OR-000001, OR-000002, OR-000003 in that order; the rejection takes no number.',
      fn: async () => {
        await ganna();
        const pay = async (name) => (await as(ids[name], `insert into public.payments (bill_id, amount, method, reference_no, proof_path) values ($1, 2400, 'gcash', '1', $2) returning payment_id`,
          [(await bill(name)).bill_id, `${ids[name]}/p.webp`])).rows[0].payment_id;
        const a = await pay('anna'); const b = await pay('ben'); const c = await pay('carl');
        const nums = [];
        nums.push((await one(ids.owner, `select * from public.verify_payment($1, true)`, [a])).receipt_number);
        await as(ids.owner, `select * from public.verify_payment($1, false)`, [b]);
        nums.push((await one(ids.owner, `select * from public.verify_payment($1, true)`, [c])).receipt_number);
        nums.push((await one(ids.owner, `select * from public.record_payment($1, 2400, '2026-10-20', 'cash')`, [(await bill('ben')).bill_id])).receipt_number);
        eq(nums.join(' '), 'OR-000001 OR-000002 OR-000003', 'numbers');
      },
    },

    // ---------------------------------------------------------------- 6. history logs
    {
      id: 'BE-IT-159', req: 'FR-025', module: 'M14', title: 'a change writes one row with the actor, the action and only the old and new values that changed',
      input: 'The owner changes Ben\'s contact number.', expected: 'One update row: actor owner, tenant Ben, old and new contact number, no other columns.',
      fn: async () => {
        await as(ids.owner, `update public.tenants set contact_number = '0917 4' where tenant_id = $1`, [ids.t_ben]);
        const logs = (await db.query(`select actor_name, action, tenant_id, old_data, new_data from public.activity_logs where table_name = 'tenants' and record_id = $1 and action = 'update'`, [String(ids.t_ben)])).rows;
        eq(logs.length, 1, 'one row');
        const l = logs[0];
        eq(`${l.actor_name} ${l.action} ${l.tenant_id}`, `owner update ${ids.t_ben}`, 'who and what');
        eq(Object.keys(l.new_data).filter((k) => k !== 'updated_at').join(), 'contact_number', 'changed columns only');
        eq(`${l.old_data.contact_number} -> ${l.new_data.contact_number}`, '0917 -> 0917 4', 'old and new');
      },
    },
    {
      id: 'BE-IT-160', req: 'FR-025', module: 'M14', title: 'an update that changes nothing but updated_at writes no row',
      input: 'Set Ben\'s updated_at only.', expected: '0 new history rows.',
      fn: async () => {
        const before = await count(`select count(*) from public.activity_logs`);
        await db.query(`update public.tenants set updated_at = now() where tenant_id = $1`, [ids.t_ben]);
        eq(await count(`select count(*) from public.activity_logs`), before, 'no row');
      },
    },
    {
      id: 'BE-IT-161', req: 'FR-025', module: 'M14', title: 'a tenant reads only the history rows about their own records',
      input: 'The owner changes Ben\'s and Carl\'s contact numbers; both read the logs.', expected: 'Ben sees only rows with his tenant id; Carl only his.',
      fn: async () => {
        await as(ids.owner, `update public.tenants set contact_number = '0917 5' where tenant_id in ($1, $2)`, [ids.t_ben, ids.t_carl]);
        for (const [uid, t] of [[ids.ben, ids.t_ben], [ids.carl, ids.t_carl]]) {
          const rows = (await as(uid, `select tenant_id from public.activity_logs`)).rows;
          eq(rows.length > 0 && rows.every((r) => String(r.tenant_id) === String(t)), true, `own rows for ${t}`);
        }
      },
    },
    {
      id: 'BE-IT-162', req: 'FR-025', module: 'M14', title: 'nobody edits or deletes a history row, the owner included',
      input: 'The owner and Ben try to update and delete history rows.', expected: '0 rows changed or deleted.',
      fn: async () => {
        await as(ids.owner, `update public.tenants set contact_number = '0917 6' where tenant_id = $1`, [ids.t_ben]);
        for (const uid of [ids.owner, ids.ben]) {
          eq((await as(uid, `update public.activity_logs set actor_name = 'x'`)).rowCount, 0, 'update');
          eq((await as(uid, `delete from public.activity_logs`)).rowCount, 0, 'delete');
        }
      },
    },
    // ---------------------------------------------------------------- 7. M24 login with username or email
    {
      id: 'BE-IT-666', req: 'FR-034', module: 'M24', title: 'login_username turns a tenant email or the owner email into the username, in any letter case',
      input: 'Give Ben the email Ben@Gmail.com and the owner the email brian@gmail.com; a signed-out visitor calls login_username with ben@gmail.com, BRIAN@gmail.com, a username and an unknown email.',
      expected: 'ben@gmail.com gives benny; BRIAN@gmail.com gives owner; "Carl" gives carl (a username is returned lower case); nobody@gmail.com gives null.',
      fn: async () => {
        await db.query(`update public.tenants set email = 'Ben@Gmail.com' where tenant_id = $1`, [ids.t_ben]);
        await db.query(`update public.billing_settings set owner_email = 'brian@gmail.com'`);
        const look = async (text) => (await as(null, `select public.login_username($1) as u`, [text])).rows[0].u;
        eq(await look('ben@gmail.com'), 'benny', 'tenant email');
        eq(await look(' BRIAN@gmail.com '), 'owner', 'owner email');
        eq(await look('Carl'), 'carl', 'username');
        eq(await look('nobody@gmail.com'), 'null', 'unknown email');
      },
    },
    {
      id: 'BE-IT-667', req: 'FR-034', module: 'M24', title: 'login_username gives nothing for the email of a tenant record with no login',
      input: 'FE (added by the owner, no login yet) has the email fe@gmail.com; call login_username(fe@gmail.com).',
      expected: 'null: there is no account to sign in to.',
      fn: async () => {
        await db.query(`update public.tenants set email = 'fe@gmail.com' where tenant_id = $1`, [ids.t_fe]);
        eq((await as(null, `select public.login_username('fe@gmail.com') as u`)).rows[0].u, 'null', 'no login');
      },
    },
    {
      id: 'BE-IT-668', req: 'FR-004', module: 'M24', title: 'one tenant record per email, whatever the letter case',
      input: 'Ben has ben@gmail.com; give Carl BEN@gmail.com; give Carl carl@gmail.com; give Dina no email and FE no email.',
      expected: 'BEN@gmail.com is refused by tenants_email_unique; carl@gmail.com is saved; two records with no email are fine.',
      fn: async () => {
        await db.query(`update public.tenants set email = 'ben@gmail.com' where tenant_id = $1`, [ids.t_ben]);
        const e = await denied('server', `update public.tenants set email = 'BEN@gmail.com' where tenant_id = $1`, [ids.t_carl]);
        if (!/tenants_email_unique/.test(e.message)) throw new Error(`wrong error: ${e.message}`);
        eq((await as('server', `update public.tenants set email = 'carl@gmail.com' where tenant_id = $1`, [ids.t_carl])).rowCount, 1, 'carl');
        eq((await as('server', `update public.tenants set email = null where tenant_id in ($1, $2)`, [ids.t_dina, ids.t_fe])).rowCount, 2, 'no email twice');
      },
    },
    {
      id: 'BE-IT-669', req: 'FR-034', module: 'M24', title: 'only the owner sets the owner email, and it must look like an email',
      input: 'As Ben, set billing_settings.owner_email; as the owner, set "brian" and then brian@gmail.com.',
      expected: 'Ben changes nothing; "brian" is refused by the check; brian@gmail.com is saved.',
      fn: async () => {
        eq((await as(ids.ben, `update public.billing_settings set owner_email = 'ben@gmail.com'`)).rowCount, 0, 'tenant');
        await denied(ids.owner, `update public.billing_settings set owner_email = 'brian'`);
        eq((await as(ids.owner, `update public.billing_settings set owner_email = 'brian@gmail.com'`)).rowCount, 1, 'owner');
      },
    },
    {
      id: 'BE-IT-670', req: 'FR-031', module: 'M24', title: 'change_username refuses a taken username with "That username is taken. Choose another one."',
      input: 'As the service role, change_username(Ben, "carl"); then as Ben himself.',
      expected: 'The service role gets "That username is taken. Choose another one." (23505); Ben may not call it at all.',
      fn: async () => {
        await db.query('savepoint sr');
        await db.query('set local role service_role');
        let msg = '';
        try { await db.query(`select public.change_username($1, 'carl')`, [ids.ben]); } catch (e) { msg = `${e.code} ${e.message}`; }
        await db.query('rollback to savepoint sr');
        await db.query('reset role');
        eq(msg, '23505 That username is taken. Choose another one.', 'message');
        await denied(ids.ben, `select public.change_username($1, 'bennyboy')`, [ids.ben]);
      },
    },
    // ---------------------------------------------------------------- 8. M25 register with an email code
    {
      id: 'BE-IT-671', req: 'FR-035', module: 'M25', title: 'otp_issue saves one code per 60 seconds per email, and a newer code replaces the older one',
      input: 'As the service role, otp_issue(nina@gmail.com, register, h1) twice in a row; then make the first code 61 seconds old and ask again with h2.',
      expected: 'First 0 (saved); second a wait of 1 to 60 seconds and nothing saved; after 60 seconds 0, and the older code is marked used.',
      fn: async () => {
        const issue = async (h) => (await as('server', `select public.otp_issue('Nina@Gmail.com', 'register', $1) as w`, [h])).rows[0].w;
        eq(await issue('h1'), 0, 'first');
        const wait = await issue('h1b');
        if (!(wait >= 1 && wait <= 60)) throw new Error(`wait ${wait}`);
        eq((await db.query(`select count(*)::int as n from private.email_codes where email = 'nina@gmail.com'`)).rows[0].n, 1, 'one row');
        await db.query(`update private.email_codes set created_at = created_at - interval '61 seconds' where email = 'nina@gmail.com'`);
        eq(await issue('h2'), 0, 'after 60 s');
        const rows = (await db.query(`select code_hash, used_at is not null as used from private.email_codes where email = 'nina@gmail.com' order by code_id`)).rows;
        eq(JSON.stringify(rows), JSON.stringify([{ code_hash: 'h1', used: true }, { code_hash: 'h2', used: false }]), 'older code used up');
      },
    },
    {
      id: 'BE-IT-672', req: 'FR-035', module: 'M25', title: 'otp_check accepts the right code once, counts wrong tries and locks the code after 5',
      input: 'Issue h1 for ana@gmail.com; check h1 twice. Issue h2 for joy@gmail.com; check a wrong hash 5 times, then h2.',
      expected: 'ana: ok, then none (used). joy: wrong 4 times, locked on the 5th, and h2 is then refused as locked.',
      fn: async () => {
        const issue = (email, h) => as('server', `select public.otp_issue($1, 'register', $2)`, [email, h]);
        const check = async (email, h) => (await as('server', `select public.otp_check($1, 'register', $2) as r`, [email, h])).rows[0].r;
        await issue('ana@gmail.com', 'h1');
        eq(await check('ANA@gmail.com', 'h1'), 'ok', 'right code');
        eq(await check('ana@gmail.com', 'h1'), 'none', 'used code');
        await issue('joy@gmail.com', 'h2');
        const answers = [];
        for (let i = 0; i < 5; i++) answers.push(await check('joy@gmail.com', 'bad'));
        eq(answers.join(','), 'wrong,wrong,wrong,wrong,locked', 'wrong tries');
        eq(await check('joy@gmail.com', 'h2'), 'locked', 'right code after 5 wrong');
      },
    },
    {
      id: 'BE-IT-673', req: 'FR-035', module: 'M25', title: 'a code stops working after 10 minutes, and a purpose or email that got no code gives none',
      input: 'Issue h1 for leo@gmail.com and make it 10 minutes old; check h1. Check h1 for the reset purpose and for an email with no code.',
      expected: 'expired; none; none.',
      fn: async () => {
        await as('server', `select public.otp_issue('leo@gmail.com', 'register', 'h1')`);
        eq((await db.query(`select expires_at - created_at = interval '10 minutes' as ok from private.email_codes where email = 'leo@gmail.com'`)).rows[0].ok, true, '10 minutes');
        await db.query(`update private.email_codes set expires_at = now() - interval '1 second' where email = 'leo@gmail.com'`);
        const check = async (email, purpose) => (await as('server', `select public.otp_check($1, $2, 'h1') as r`, [email, purpose])).rows[0].r;
        eq(await check('leo@gmail.com', 'register'), 'expired', 'late');
        eq(await check('leo@gmail.com', 'reset'), 'none', 'other purpose');
        eq(await check('nobody@gmail.com', 'register'), 'none', 'no code');
      },
    },
    {
      id: 'BE-IT-674', req: 'FR-035', module: 'M25', title: 'only the service role reaches the codes: visitors and signed-in users cannot read them or call the code functions',
      input: 'As a signed-out visitor and as Ben: select from private.email_codes; call otp_issue, otp_check and register_taken.',
      expected: 'Every one is refused (no privilege); the service role may call all three.',
      fn: async () => {
        for (const who of [null, ids.ben]) {
          await denied(who, `select * from private.email_codes`);
          await denied(who, `select public.otp_issue('x@gmail.com', 'register', 'h')`);
          await denied(who, `select public.otp_check('x@gmail.com', 'register', 'h')`);
          await denied(who, `select public.register_taken('carl', 'x@gmail.com')`);
        }
        // The api functions use the service role, which may call them.
        await db.query('savepoint sr');
        await db.query('set local role service_role');
        try {
          await db.query(`select public.otp_issue('sr@gmail.com', 'register', 'h'), public.otp_check('sr@gmail.com', 'register', 'h'), public.register_taken('carl', 'sr@gmail.com')`);
        } finally {
          await db.query('rollback to savepoint sr');
          await db.query('reset role');
        }
      },
    },
    {
      id: 'BE-IT-675', req: 'FR-035', module: 'M25', title: 'register_taken tells a used username or email (tenant or owner, any letter case) before a code is sent',
      input: 'Ben has ben@gmail.com and the owner brian@gmail.com; as the service role call register_taken with (CARL, new@gmail.com), (nina, BEN@gmail.com), (nina, Brian@Gmail.com), (nina, new@gmail.com).',
      expected: 'username; email; email; null.',
      fn: async () => {
        await db.query(`update public.tenants set email = 'ben@gmail.com' where tenant_id = $1`, [ids.t_ben]);
        await db.query(`update public.billing_settings set owner_email = 'brian@gmail.com'`);
        const taken = async (u, e) => (await as('server', `select public.register_taken($1, $2) as t`, [u, e])).rows[0].t;
        eq(await taken('CARL', 'new@gmail.com'), 'username', 'username');
        eq(await taken('nina', 'BEN@gmail.com'), 'email', 'tenant email');
        eq(await taken('nina', 'Brian@Gmail.com'), 'email', 'owner email');
        eq(await taken('nina', 'new@gmail.com'), 'null', 'free');
      },
    },
    // ---------------------------------------------------------------- 10. M27 registered tenants, unique details
    {
      id: 'BE-IT-685', req: 'FR-037', module: 'M27', title: 'no two active tenants share a full name (any case or spacing), an email or a real contact number; an inactive tenant frees them',
      input: 'Ben is "Ben Dela Cruz", ben@gmail.com, 0917 123 4567. Give Carl "ben  DELA cruz"; BEN@gmail.com; 0917-123-4567. Mark Ben inactive and try again. Short numbers like 0917 are not compared.',
      expected: 'The three are refused by tenants_full_name_unique, tenants_email_unique and tenants_contact_unique while Ben is active; all three are saved once Ben is inactive; two tenants with 0917 are fine.',
      fn: async () => {
        await db.query(`update public.tenants set full_name = 'Ben Dela Cruz', email = 'ben@gmail.com', contact_number = '0917 123 4567' where tenant_id = $1`, [ids.t_ben]);
        for (const [sql, index] of [
          [`update public.tenants set full_name = 'ben  DELA cruz' where tenant_id = $1`, 'tenants_full_name_unique'],
          [`update public.tenants set email = 'BEN@gmail.com' where tenant_id = $1`, 'tenants_email_unique'],
          [`update public.tenants set contact_number = '0917-123-4567' where tenant_id = $1`, 'tenants_contact_unique'],
        ]) {
          const e = await denied('server', sql, [ids.t_carl]);
          if (!e.message.includes(index)) throw new Error(`${index}: ${e.message}`);
        }
        eq((await as('server', `update public.tenants set contact_number = '0917' where tenant_id in ($1, $2)`, [ids.t_carl, ids.t_dina])).rowCount, 2, 'short numbers');
        await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_ben]);
        eq((await as('server', `update public.tenants set full_name = 'Ben Dela Cruz', email = 'ben@gmail.com', contact_number = '0917 123 4567' where tenant_id = $1`, [ids.t_carl])).rowCount, 1, 'freed');
      },
    },
    {
      id: 'BE-IT-686', req: 'FR-037', module: 'M28', title: 'the owner adds a typed-in tenant with add_tenant (no login yet); a tenant cannot; sign-up still makes records',
      input: 'As the owner: add_tenant(Typed In, 0917 000 9999, room 203, 2026-10-19). As a tenant: insert into tenants and call add_tenant. As the server: the sign-up trigger makes a record for a new login.',
      expected: 'The owner gets a new active record with no login and a room 203 stay; once 203 is full add_tenant saves nothing; the tenant is refused both ways; the new login gets its tenant record.',
      fn: async () => {
        const id = (await as(ids.owner, `select public.add_tenant('Typed In', '0917 000 9999', $1, '2026-10-19') as id`, [ids.r203])).rows[0].id;
        eq(await count(`select count(*) from public.tenants where tenant_id = $1 and user_id is null and status = 'active'`, [id]), 1, 'typed record');
        eq(await count(`select count(*) from public.room_assignments where tenant_id = $1 and room_id = $2 and date_ended is null`, [id, ids.r203]), 1, 'stay');
        await db.query(`update public.rooms set capacity = public.room_occupants(room_id) where room_id = $1`, [ids.r203]);
        const before = await count(`select count(*) from public.tenants`);
        const full = await denied(ids.owner, `select public.add_tenant('Full Room', '0917 000 9997', $1, '2026-10-19')`, [ids.r203]);
        eq(/full/.test(full.message), true, `full room: ${full.message}`);
        eq(await count(`select count(*) from public.tenants`), before, 'a full room saves no record');
        await denied(ids.ben, `insert into public.tenants (full_name, contact_number) values ('Typed Two', '0917 000 9998')`);
        await denied(ids.ben, `select public.add_tenant('Typed Two', '0917 000 9998', $1, '2026-10-19')`, [ids.r203]);
        const u = (await db.query(`insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'newbie@santosbh.local', '{"full_name":"New Bie","contact_number":"0917 000 8888"}') returning id`)).rows[0].id;
        eq(await count(`select count(*) from public.tenants where user_id = $1 and full_name = 'New Bie'`, [u]), 1, 'sign-up record');
      },
    },
    {
      id: 'BE-IT-687', req: 'FR-037', module: 'M27', title: 'register_taken also tells a full name or a contact number another active tenant has',
      input: 'Ben is "Ben Dela Cruz" with 0917 123 4567; register_taken(nina, nina@gmail.com, "BEN dela  Cruz", 0918 000 0000); then (nina, nina@gmail.com, Nina Cruz, 0917-123-4567); then with Ben inactive.',
      expected: 'full_name; contact; null once Ben is inactive.',
      fn: async () => {
        await db.query(`update public.tenants set full_name = 'Ben Dela Cruz', contact_number = '0917 123 4567' where tenant_id = $1`, [ids.t_ben]);
        const taken = async (n, c) => (await as('server', `select public.register_taken('nina', 'nina@gmail.com', $1, $2) as t`, [n, c])).rows[0].t;
        eq(await taken('BEN dela  Cruz', '0918 000 0000'), 'full_name', 'name');
        eq(await taken('Nina Cruz', '0917-123-4567'), 'contact', 'contact');
        await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ids.t_ben]);
        eq(await taken('Ben Dela Cruz', '0917 123 4567'), 'null', 'inactive frees them');
      },
    },
    // ---------------------------------------------------------------- 10. M29 manage accounts in Settings
    {
      id: 'BE-IT-690', req: 'FR-038', module: 'M29', title: 'account_list gives the owner every tenant login with its room, manager and whether it has history; a tenant cannot call it',
      input: 'As the owner: account_list(). As Ben: account_list().',
      expected: 'The owner gets anna, benny, carl and dina (not the owner, not FE who has no login): anna room 101 and manager; benny 101 and carl 201 with history; dina no room and no history. Ben is refused.',
      fn: async () => {
        const rows = (await as(ids.owner, `select username, room_number, is_manager, in_use from public.account_list()`)).rows;
        eq(rows.map((r) => r.username).sort().join(','), 'anna,benny,carl,dina', 'accounts');
        const by = Object.fromEntries(rows.map((r) => [r.username, r]));
        eq(`${by.anna.room_number} ${by.anna.is_manager} ${by.anna.in_use}`, '101 true true', 'anna');
        eq(`${by.benny.room_number} ${by.benny.in_use}`, '101 true', 'ben');
        eq(`${by.carl.room_number} ${by.carl.in_use}`, '201 true', 'carl');
        eq(`${by.dina.room_number} ${by.dina.is_manager} ${by.dina.in_use}`, 'null false false', 'dina');
        await denied(ids.ben, `select * from public.account_list()`);
      },
    },
    {
      id: 'BE-IT-691', req: 'FR-038', module: 'M29', title: 'set_account_status makes an account inactive like Mark Inactive, and active again; only the owner, only tenant logins',
      input: 'As the owner: set ANNA (manager, room 101) inactive, then active. As Ben: set Carl inactive. As the owner: set the owner account inactive.',
      expected: 'ANNA: login and record inactive, room 101 ended, no manager; then login and record active again with no room. Ben is refused; the owner account is "Account not found".',
      fn: async () => {
        await as(ids.owner, `select public.set_account_status($1, 'inactive')`, [ids.anna]);
        eq((await db.query(`select status from public.profiles where id = $1`, [ids.anna])).rows[0].status, 'inactive', 'login');
        eq((await db.query(`select status from public.tenants where tenant_id = $1`, [ids.t_anna])).rows[0].status, 'inactive', 'record');
        eq(await count(`select count(*) from public.room_assignments where tenant_id = $1 and date_ended is null`, [ids.t_anna]), 0, 'room ended');
        eq(await count(`select count(*) from public.tenant_manager`), 0, 'manager ended');
        await as(ids.owner, `select public.set_account_status($1, 'active')`, [ids.anna]);
        eq((await db.query(`select p.status || ' ' || t.status as s from public.profiles p join public.tenants t on t.user_id = p.id where p.id = $1`, [ids.anna])).rows[0].s, 'active active', 'restored');
        await denied(ids.ben, `select public.set_account_status($1, 'inactive')`, [ids.carl]);
        const e = await denied(ids.owner, `select public.set_account_status($1, 'inactive')`, [ids.owner]);
        eq(e.message, 'Account not found', 'owner account');
      },
    },
    {
      id: 'BE-IT-692', req: 'FR-038', module: 'M29', title: 'Restore is refused when another active tenant now has the same full name, and nothing changes',
      input: 'Set BEN inactive; give CARL the full name "ben"; as the owner set BEN active.',
      expected: 'Refused by tenants_full_name_unique; the login and record of BEN stay inactive.',
      fn: async () => {
        await as(ids.owner, `select public.set_account_status($1, 'inactive')`, [ids.ben]);
        await db.query(`update public.tenants set full_name = 'ben' where tenant_id = $1`, [ids.t_carl]);
        const e = await denied(ids.owner, `select public.set_account_status($1, 'active')`, [ids.ben]);
        eq(e.message.includes('tenants_full_name_unique'), true, e.message);
        eq((await db.query(`select p.status || ' ' || t.status as s from public.profiles p join public.tenants t on t.user_id = p.id where p.id = $1`, [ids.ben])).rows[0].s, 'inactive inactive', 'unchanged');
      },
    },
    {
      id: 'BE-IT-693', req: 'FR-038', module: 'M29', title: 'delete_account_permanently removes a login with no history and its record, logged; an account with history is refused',
      input: 'As the owner: delete DINA (no room, no bills) permanently; then BEN (room 101). As Ben: delete CARL.',
      expected: 'The record, profile and Auth login of DINA are gone and one tenants delete log names the owner; BEN is refused with "This account has history. Use Delete to make it inactive instead." and stays; Ben is refused.',
      fn: async () => {
        await as(ids.owner, `select public.delete_account_permanently($1)`, [ids.dina]);
        eq(await count(`select count(*) from public.tenants where tenant_id = $1`, [ids.t_dina]), 0, 'record');
        eq(await count(`select count(*) from public.profiles where id = $1`, [ids.dina]), 0, 'profile');
        eq(await count(`select count(*) from auth.users where id = $1`, [ids.dina]), 0, 'login');
        eq(await count(`select count(*) from public.activity_logs where table_name = 'tenants' and action = 'delete' and record_id = $1 and actor_id = $2`, [String(ids.t_dina), ids.owner]), 1, 'logged');
        const e = await denied(ids.owner, `select public.delete_account_permanently($1)`, [ids.ben]);
        eq(e.message, 'This account has history. Use Delete to make it inactive instead.', 'history');
        eq(await count(`select count(*) from public.profiles where id = $1`, [ids.ben]), 1, 'ben stays');
        await denied(ids.ben, `select public.delete_account_permanently($1)`, [ids.carl]);
      },
    },
    {
      id: 'BE-IT-694', req: 'FR-038', module: 'M29', title: 'account_in_use counts a past room or a concern as history; nobody calls it straight',
      input: 'DINA has nothing; give DINA a concern; take it back; give DINA an ended room stay. As the owner call account_in_use.',
      expected: 'false; true (false again once the concern is taken back); true. The direct call by the owner is refused.',
      fn: async () => {
        const inUse = async () => (await db.query(`select public.account_in_use($1) as u`, [ids.dina])).rows[0].u;
        eq(await inUse(), false, 'nothing');
        await db.query('savepoint concern');
        await db.query(`insert into public.concerns (tenant_id, subject, details) values ($1, 'Sink', 'Leaks')`, [ids.t_dina]);
        eq(await inUse(), true, 'concern');
        await db.query('rollback to savepoint concern');
        eq(await inUse(), false, 'concern taken back');
        await db.query(`insert into public.room_assignments (tenant_id, room_id, date_started, date_ended) values ($1, $2, '2026-01-01', '2026-02-01')`, [ids.t_dina, ids.r202]);
        eq(await inUse(), true, 'past room');
        await denied(ids.owner, `select public.account_in_use($1)`, [ids.dina]);
      },
    },
    // ---------------------------------------------------------------- 11. M31 clear storage
    {
      id: 'BE-IT-695', req: 'FR-040', module: 'M31', title: 'clear_months lists the past months that still have photo files, without the proof of a payment still Pending; owner only',
      input: 'October bills saved with 3 bill photos (1,000 bytes each in Storage); Ben sends a GCash proof (500 bytes), Pending; the owner calls clear_months; the owner verifies it and calls again; Ben calls it.',
      expected: 'October 2026: 0 proofs, 3 bill photos, 3,000 bytes; after the verify 1 proof, 3 bill photos, 3,500 bytes. Ben is refused.',
      fn: async () => {
        const b = await ganna();
        for (const p of ['2026-10/101.jpg', '2026-10/201.jpg', '2026-10/rest.jpg']) await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('utility-bills', $1, '{"size": 1000}')`, [p]);
        await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('proofs', $1, '{"size": 500}')`, [`${ids.ben}/oct.webp`]);
        const pay = await benPays(b);
        const months = async () => (await as(ids.owner, `select month::text, proofs, bill_photos, bytes from public.clear_months()`)).rows.map((r) => `${r.month} ${r.proofs} ${r.bill_photos} ${r.bytes}`).join('|');
        eq(await months(), '2026-10-01 0 3 3000', 'pending proof left out');
        await as(ids.owner, `select * from public.verify_payment($1, true)`, [pay]);
        eq(await months(), '2026-10-01 1 3 3500', 'verified proof counted');
        await denied(ids.ben, `select * from public.clear_months()`);
      },
    },
    {
      id: 'BE-IT-696', req: 'FR-040', module: 'M31', title: 'the current month and a file that is not in Storage are never offered for clearing',
      input: 'October bills saved, only the rest house photo in Storage; utility bills of the current month (Manila) saved with its photos in Storage; the owner calls clear_months.',
      expected: 'Only October 2026 with 1 bill photo; the current month is not listed.',
      fn: async () => {
        await ganna();
        await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('utility-bills', '2026-10/rest.jpg', '{"size": 1000}')`);
        await as(ids.anna, `select public.save_utility_bills(date_trunc('month', now() at time zone 'Asia/Manila')::date, 900, 'now/rest.jpg', $1::jsonb)`,
          [JSON.stringify([{ room_id: ids.r101, amount: 1200, photo_path: 'now/101.jpg' }])]);
        for (const p of ['now/rest.jpg', 'now/101.jpg']) await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('utility-bills', $1, '{"size": 1000}')`, [p]);
        const rows = (await as(ids.owner, `select month::text, proofs, bill_photos from public.clear_months()`)).rows;
        eq(rows.map((r) => `${r.month} ${r.proofs} ${r.bill_photos}`).join('|'), '2026-10-01 0 1', 'months');
      },
    },
    {
      id: 'BE-IT-697', req: 'FR-040', module: 'M31', title: 'files_to_clear gives the server the files of one month; nobody signed in can call it or clearable_files',
      input: 'October bills saved with 2 photos in Storage; the service role calls files_to_clear(2026-10-15); the owner and Ben call files_to_clear and clearable_files.',
      expected: 'The server gets the 2 paths with their month and size; the owner and Ben are refused both.',
      fn: async () => {
        await ganna();
        for (const p of ['2026-10/101.jpg', '2026-10/rest.jpg']) await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('utility-bills', $1, '{"size": 700}')`, [p]);
        const rows = (await as('server', `select bucket_id, path, month::text, bytes from public.files_to_clear('2026-10-15')`)).rows;
        eq(rows.map((r) => `${r.bucket_id} ${r.path} ${r.month} ${r.bytes}`).join('|'), 'utility-bills 2026-10/101.jpg 2026-10-01 700|utility-bills 2026-10/rest.jpg 2026-10-01 700', 'files');
        for (const who of [ids.owner, ids.ben]) {
          await denied(who, `select * from public.files_to_clear('2026-10-01')`);
          await denied(who, `select * from public.clearable_files()`);
        }
      },
    },
    {
      id: 'BE-IT-698', req: 'FR-040', module: 'M31', title: 'a cleared file is no longer offered, and cleared_files shows each user only the files they could open',
      input: 'Two October bill photos and the verified proofs of Ben and Anna in Storage; the server lists the 101 photo and both proofs in cleared_files; the owner calls clear_months; Ben, Anna and the owner read cleared_files; Ben inserts a row.',
      expected: 'clear_months shows 0 proofs and 1 bill photo. The owner sees 3 rows, Ben sees the bill photo and his own proof (2), Anna the bill photo and her proof (2). The insert by Ben is refused.',
      fn: async () => {
        await ganna();
        for (const p of ['2026-10/101.jpg', '2026-10/rest.jpg']) await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('utility-bills', $1, '{"size": 100}')`, [p]);
        for (const n of ['ben', 'anna']) {
          const path = `${ids[n]}/oct.webp`;
          await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('proofs', $1, '{"size": 100}')`, [path]);
          const pid = (await as(ids[n], `insert into public.payments (bill_id, amount, method, reference_no, proof_path) values ($1, 100, 'gcash', '1', $2) returning payment_id`, [(await bill(n)).bill_id, path])).rows[0].payment_id;
          await as(ids.owner, `select * from public.verify_payment($1, true)`, [pid]);
        }
        await as('server', `insert into public.cleared_files (bucket_id, path, month, bytes) values ('utility-bills', '2026-10/101.jpg', '2026-10-01', 100), ('proofs', $1, '2026-10-01', 100), ('proofs', $2, '2026-10-01', 100)`,
          [`${ids.ben}/oct.webp`, `${ids.anna}/oct.webp`]);
        const m = (await as(ids.owner, `select proofs, bill_photos from public.clear_months()`)).rows;
        eq(m.map((r) => `${r.proofs} ${r.bill_photos}`).join('|'), '0 1', 'left to clear');
        eq((await as(ids.owner, `select * from public.cleared_files`)).rowCount, 3, 'owner');
        eq((await as(ids.ben, `select path from public.cleared_files order by path`)).rows.map((r) => r.path).join('|'), ['2026-10/101.jpg', `${ids.ben}/oct.webp`].sort().join('|'), 'ben');
        eq((await as(ids.anna, `select * from public.cleared_files`)).rowCount, 2, 'anna');
        await denied(ids.ben, `insert into public.cleared_files (bucket_id, path, month) values ('proofs', 'x/y.webp', '2026-10-01')`);
      },
    },
    {
      id: 'BE-IT-699', req: 'FR-040', module: 'M31', title: 'the monthly shrink job skips a photo that Clear Storage deleted',
      input: 'A GCash proof from 13 months ago; photos_due_for_shrink; then list it in cleared_files; photos_due_for_shrink again.',
      expected: 'First the proof is due; after it is cleared it is not.',
      fn: async () => {
        const b = await ganna();
        await db.query(`insert into public.payments (bill_id, amount, method, reference_no, proof_path, created_at) values ($1, 10, 'gcash', '1', 'old/p.webp', now() - interval '13 months')`, [b.bill_id]);
        const due = async () => (await as('server', `select path from public.photos_due_for_shrink(12, 200)`)).rows.map((r) => r.path).includes('old/p.webp');
        eq(await due(), true, 'due');
        await as('server', `insert into public.cleared_files (bucket_id, path, month) values ('proofs', 'old/p.webp', '2025-10-01')`);
        eq(await due(), false, 'skipped');
      },
    },
    // ---------------------------------------------------------------- 9. M26 forgot password with an email code
    {
      id: 'BE-IT-681', req: 'FR-036', module: 'M26', title: 'reset_target finds the account and its email from a username or an email, for tenants and the owner',
      input: 'Ben has Ben@Gmail.com, the owner brian@gmail.com, Carl no email, Dina is inactive; as the service role call reset_target with ben@gmail.com, BENNY, Brian@Gmail.com, carl, dina and nobody.',
      expected: 'ben@gmail.com and BENNY give Ben with Ben@Gmail.com; Brian@Gmail.com gives the owner with brian@gmail.com; carl gives Carl with no email; dina gives Dina marked inactive; nobody gives no row.',
      fn: async () => {
        await db.query(`update public.tenants set email = 'Ben@Gmail.com' where tenant_id = $1`, [ids.t_ben]);
        await db.query(`update public.billing_settings set owner_email = 'brian@gmail.com'`);
        await db.query(`update public.tenants set email = null where tenant_id = $1`, [ids.t_carl]);
        await db.query(`update public.profiles set status = 'inactive' where id = $1`, [ids.dina]);
        const find = async (who) => (await as('server', `select username, email, status::text from public.reset_target($1)`, [who])).rows;
        eq(JSON.stringify(await find('ben@gmail.com')), JSON.stringify([{ username: 'benny', email: 'Ben@Gmail.com', status: 'active' }]), 'tenant by email');
        eq(JSON.stringify(await find('BENNY')), JSON.stringify([{ username: 'benny', email: 'Ben@Gmail.com', status: 'active' }]), 'tenant by username');
        eq(JSON.stringify(await find('Brian@Gmail.com')), JSON.stringify([{ username: 'owner', email: 'brian@gmail.com', status: 'active' }]), 'owner by email');
        eq((await find('carl'))[0].email, 'null', 'no email');
        eq((await find('dina'))[0].status, 'inactive', 'inactive');
        eq((await find('nobody')).length, 0, 'unknown');
      },
    },
    {
      id: 'BE-IT-682', req: 'FR-036', module: 'M26', title: 'only the service role may call reset_target, since it gives out emails',
      input: 'As a signed-out visitor and as Ben, call reset_target(benny); then as the service role.',
      expected: 'The visitor and Ben are refused; the service role gets the row.',
      fn: async () => {
        await denied(null, `select * from public.reset_target('benny')`);
        await denied(ids.ben, `select * from public.reset_target('benny')`);
        await db.query('savepoint sr');
        await db.query('set local role service_role');
        let n = 0;
        try { n = (await db.query(`select * from public.reset_target('benny')`)).rowCount; } finally {
          await db.query('rollback to savepoint sr');
          await db.query('reset role');
        }
        eq(n, 1, 'service role');
      },
    },
  ];
}

export function backendTests(db, helpers) {
  return Object.fromEntries(backendCases(db, helpers).map((c) => [`${c.id} ${c.title}`, c.fn]));
}
