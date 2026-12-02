// M21 Part B7: the API functions against the real local Supabase, with no mocks, BE-IT-656 upward. M27 removed
// api/admin/accounts and api/admin/password (BE-IT-656, 657); M28 put them back on the tenant profile.
// The real handlers in api/ are loaded through Vite (as the dev server runs them) and called with real logins.
// Auth cannot run inside the database test transaction, so these run after it, on their own temporary accounts
// (it.*@santosbh.local) and tenant records, which are removed again at the end, pass or fail.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { clearMail, latestCode, mailCount } from '../../scripts/mailpit.mjs';

const PASSWORD = 'it-start-2026';

export function apiCases() {
  return [
    {
      id: 'BE-IT-656', req: 'FR-005', module: 'M3', title: 'api/admin/accounts creates a login that is linked to the tenant record and can sign in; an inactive tenant is refused',
      input: 'As the owner, POST { tenantId: <new tenant>, username: it.fe, password } to api/admin/accounts.',
      expected: '201; auth has it.fe@santosbh.local; the tenant record has the login; it.fe signs in; a tenant caller gets 403; the same username again gets 409 "That username is taken. Choose another one."; an inactive record gets 409.',
    },
    {
      id: 'BE-IT-657', req: 'FR-028', module: 'M19', title: 'api/admin/password resets a tenant password: the new one signs in, the old one does not, one log row without the password',
      input: 'As the owner, POST { tenantId: <it.ben>, password: <a new password> } to api/admin/password.',
      expected: '200; it.ben signs in with the new password and not with the old one; one auth_password log row that does not contain the password; a tenant caller gets 403.',
    },
    {
      id: 'BE-IT-658', req: 'FR-031', module: 'M11', title: 'api/account/username changes the profile and the login email together',
      input: 'As it.carl, POST { username: it.carl2 } to api/account/username; then a username already taken.',
      expected: '200; profile it.carl2 and login it.carl2@santosbh.local; it.carl2 signs in, it.carl does not; the taken name gets 409 and changes nothing.',
    },
    {
      id: 'BE-IT-676', req: 'FR-035', module: 'M25', title: 'api/account/register emails a code, and makes the tenant account only after the right code',
      input: 'POST step "send" with a full form for it.nina (it.nina@example.test); read the code from the mail catcher; POST step "verify" with a wrong code, then the right one.',
      expected: 'send 200 with the hidden email; one email with a 6-digit code; no account yet; wrong code 400 "Wrong or expired code"; right code 201; it.nina signs in; her tenant record has the name, contact number and email.',
    },
    {
      id: 'BE-IT-677', req: 'FR-035', module: 'M25', title: 'api/account/register refuses an empty box, capital letters, a taken username, a used email and a second code within 60 seconds',
      input: 'POST step "send" with no email; with username It.Joy; with username it.ben; with the email it.nina already has; then a good form twice in a row.',
      expected: '400 "Please fill in every box"; 400 "Username must use small letters only."; 409 "That username is taken. Choose another one."; 409 "Email has already been used"; 200 then 429 with the seconds to wait, and only one email.',
    },
    {
      id: 'BE-IT-678', req: 'FR-035', module: 'M25', title: 'public sign-up is off, so nobody can skip the email code',
      input: 'A signed-out visitor calls supabase.auth.signUp for it.skip@santosbh.local.',
      expected: 'Refused ("Signups not allowed"); no login is made.',
    },
    {
      id: 'BE-IT-679', req: 'FR-035', module: 'M25', title: 'api/account/register refuses at Verify a username or an email that someone took after the code was sent',
      input: 'Send a code for it.kim; then an account it.kim is made; verify with the right code. Send a code for it.lee (it.lee@example.test); then it.ben gets that email; verify with the right code.',
      expected: '409 "That username is taken. Choose another one." and 409 "Email has already been used"; still only one it.kim login and no it.lee login.',
    },
    {
      id: 'BE-IT-680', req: 'FR-035', module: 'M25', title: 'api/account/register locks a code after 5 wrong tries, so the right code no longer makes the account',
      input: 'Send a code for it.max; POST step "verify" with a wrong code 5 times; then with the right code.',
      expected: 'Four "Wrong or expired code" answers, then "Too many wrong tries. Send a new code."; the right code also gets 400 "Too many wrong tries"; no it.max login.',
    },
    {
      id: 'BE-IT-683', req: 'FR-036', module: 'M26', title: 'api/account/forgot emails a code to the account, and the right code sets the new password',
      input: 'it.ben has the email it.ben@example.test. POST step "send" with who it.ben@example.test; read the code; POST step "reset" with a wrong code, then the right code and a new password.',
      expected: 'send 200 with the hidden email; wrong code 400 and the old password still works; right code 200; the new password signs in, the old one does not; one auth_password log row without the password.',
    },
    {
      id: 'BE-IT-684', req: 'FR-036', module: 'M26', title: 'api/account/forgot gives the same answer for an unknown or inactive account and sends nothing; an account with no email is told to ask the owner',
      input: 'POST step "send" for nobody.here; for it.carl after the owner marks it inactive; for it.joy with no email.',
      expected: 'nobody.here and inactive it.carl: 200 with the same message and no email sent; it.joy: 409 "This account has no email. Ask the owner to reset your password."',
    },
    {
      id: 'BE-IT-688', req: 'FR-037', module: 'M27', title: 'api/account/register refuses a full name or contact number another active tenant has, and takes them once that tenant is inactive',
      input: 'it.ben is "IT Ben Uy" with 0917 555 0201; POST step "send" with "it ben  UY"; with 0917-555-0201; mark it.ben inactive; send again.',
      expected: '409 "Full name has already been used"; 409 "Contact number has already been used"; then 200 and a code is emailed.',
    },
    {
      id: 'BE-IT-689', req: 'FR-037', module: 'M27', title: 'the owner gives a tenant who registered through the api a room, and that tenant sees it',
      input: 'it.room registers with the emailed code; the signed-in owner calls assign_registered_tenant for it.room into a free room; it.room reads its room history.',
      expected: 'One current stay in that room; it.room sees exactly that stay.',
    },
    {
      id: 'BE-IT-700', req: 'FR-040', module: 'M31', title: 'api/admin/storage deletes the photo files of one past month, lists them as cleared and writes one history row; the records stay',
      input: 'A January 2020 rest house bill with its photo in Storage. As a tenant, then as the owner: POST { month: 2020-01 }; then 2020-01 again, the current month and "2020-13".',
      expected: 'Tenant 403. Owner 200 with 0 proofs and 1 bill photo; the file is gone from Storage; cleared_files has it; the bill row is still there; one storage_files delete row in the history logs. Again: 404; current month and a bad month: 400.',
    },
    {
      id: 'BE-IT-701', req: 'FR-039', module: 'M30', title: 'api/admin/backups lists the backups newest first, downloads one as saved, and checks every table against the database',
      input: 'Two backups in a backup folder: 2020-01-02 made now by the real backup code, 2020-01-01 the same without "rooms". As a tenant, then the owner: list; download 2020-01-02; check both; download 2019-12-31; check a bad day.',
      expected: 'Tenant 403. List: 2020-01-02 then 2020-01-01 with their sizes. Download: the same text as the file. Check 2020-01-02: ok, every table with the same rows as now. Check 2020-01-01: not ok, "rooms" missing. Unknown day 404, bad day 400.',
    },
  ];
}

export async function runApiTests({ db, local, record }) {
  process.env.SUPABASE_URL = local.apiUrl;
  process.env.SUPABASE_SERVICE_ROLE_KEY = local.serviceRoleKey;
  const anon = () => createClient(local.apiUrl, local.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const service = createClient(local.apiUrl, local.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const signIn = async (username, password) => {
    const { data, error } = await anon().auth.signInWithPassword({ email: `${username}@santosbh.local`, password });
    return error ? null : data.session.access_token;
  };
  const call = async (handler, token, body) => {
    const out = { status: 0, body: undefined };
    const res = { status(c) { out.status = c; return res; }, json(b) { out.body = b; }, end() {} };
    await handler({ method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
    return out;
  };
  const check = (ok, what) => { if (!ok) throw new Error(what); };

  const made = { users: [], tenants: [] };
  const makeUser = async (username, role = 'tenant') => {
    const { data, error } = await service.auth.admin.createUser({ email: `${username}@santosbh.local`, password: PASSWORD, email_confirm: true, user_metadata: { full_name: username.toUpperCase() } });
    if (error) throw new Error(`setup ${username}: ${error.message}`);
    made.users.push(data.user.id);
    const t = (await db.query(`select tenant_id from public.tenants where user_id = $1`, [data.user.id])).rows[0];
    if (role === 'admin') {
      await db.query(`delete from public.tenants where user_id = $1`, [data.user.id]);
      await db.query(`update public.profiles set role = 'admin' where id = $1`, [data.user.id]);
    } else made.tenants.push(t.tenant_id);
    return { id: data.user.id, tenantId: t?.tenant_id };
  };

  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const load = async (p) => (await vite.ssrLoadModule(p)).default;
    const accounts = await load('/api/admin/accounts.ts');
    const password = await load('/api/admin/password.ts');
    const username = await load('/api/account/username.ts');
    const register = await load('/api/account/register.ts');
    const mailUrl = local.mailUrl;

    await cleanup(db); // anything left by an interrupted run
    await makeUser('it.owner', 'admin');
    await makeUser('it.ben');
    await makeUser('it.carl');
    const ownerToken = await signIn('it.owner', PASSWORD);
    const benToken = await signIn('it.ben', PASSWORD);
    const cases = apiCases();
    const byId = (id) => cases.find((c) => c.id === id);

    await record(byId('BE-IT-656'), async () => {
      const fe = (await db.query(`insert into public.tenants (full_name, contact_number) values ('IT FE', '0917') returning tenant_id`)).rows[0].tenant_id;
      made.tenants.push(fe);
      const r = await call(accounts, ownerToken, { tenantId: fe, username: 'it.fe', password: PASSWORD });
      check(r.status === 201, `owner: ${r.status} ${JSON.stringify(r.body)}`);
      made.users.push(r.body.userId);
      const linked = (await db.query(`select t.user_id = u.id as ok from public.tenants t join auth.users u on u.email = 'it.fe@santosbh.local' where t.tenant_id = $1`, [fe])).rows[0];
      check(linked?.ok === true, 'the tenant record is not linked to the new login');
      check(!!(await signIn('it.fe', PASSWORD)), 'it.fe cannot sign in');
      check((await call(accounts, benToken, { tenantId: fe, username: 'it.other', password: PASSWORD })).status === 403, 'a tenant was not refused');
      const other = (await db.query(`insert into public.tenants (full_name, contact_number) values ('IT Other', '0917') returning tenant_id`)).rows[0].tenant_id;
      made.tenants.push(other);
      const taken = await call(accounts, ownerToken, { tenantId: other, username: 'it.fe', password: PASSWORD });
      check(taken.status === 409 && taken.body.error === 'That username is taken. Choose another one.', `taken: ${JSON.stringify(taken.body)}`);
      await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [other]);
      check((await call(accounts, ownerToken, { tenantId: other, username: 'it.other', password: PASSWORD })).status === 409, 'an inactive record was not refused');
    });

    await record(byId('BE-IT-657'), async () => {
      const ben = (await db.query(`select tenant_id from public.tenants t join auth.users u on u.id = t.user_id where u.email = 'it.ben@santosbh.local'`)).rows[0].tenant_id;
      check((await call(password, benToken, { tenantId: ben, password: 'it-new-2026' })).status === 403, 'a tenant was not refused');
      const r = await call(password, ownerToken, { tenantId: ben, password: 'it-new-2026' });
      check(r.status === 200, `owner: ${r.status} ${JSON.stringify(r.body)}`);
      check(!!(await signIn('it.ben', 'it-new-2026')), 'the new password does not sign in');
      check(!(await signIn('it.ben', PASSWORD)), 'the old password still signs in');
      const logs = (await db.query(`select * from public.activity_logs where table_name = 'auth_password' and record_id = $1`, [String(ben)])).rows;
      check(logs.length === 1, `${logs.length} log rows`);
      check(!JSON.stringify(logs).includes('it-new-2026'), 'the log row holds the password');
    });

    await record(byId('BE-IT-658'), async () => {
      const carlToken = await signIn('it.carl', PASSWORD);
      const r = await call(username, carlToken, { username: 'it.carl2' });
      check(r.status === 200, `change: ${r.status} ${JSON.stringify(r.body)}`);
      const row = (await db.query(`select p.username, u.email from public.profiles p join auth.users u on u.id = p.id where u.email like 'it.carl%'`)).rows[0];
      check(row?.username === 'it.carl2' && row.email === 'it.carl2@santosbh.local', `profile and email: ${JSON.stringify(row)}`);
      check(!!(await signIn('it.carl2', PASSWORD)), 'the new username does not sign in');
      check(!(await signIn('it.carl', PASSWORD)), 'the old username still signs in');
      const taken = await call(username, await signIn('it.carl2', PASSWORD), { username: 'it.owner' });
      check(taken.status === 409, `taken: ${taken.status}`);
      check((await db.query(`select username from public.profiles where username = 'it.carl2'`)).rowCount === 1, 'the taken name changed the profile');
    });

    const form = (over = {}) => ({ fullName: 'IT Nina Cruz', username: 'it.nina', contactNumber: '0917 555 0101', email: 'it.nina@example.test', password: PASSWORD, confirmPassword: PASSWORD, ...over });

    await record(byId('BE-IT-676'), async () => {
      await clearMail(mailUrl, 'it.nina@example.test');
      const sent = await call(register, null, { step: 'send', ...form() });
      check(sent.status === 200 && sent.body.sentTo === 'i***@example.test', `send: ${sent.status} ${JSON.stringify(sent.body)}`);
      const code = await latestCode(mailUrl, 'it.nina@example.test');
      check(/^\d{6}$/.test(code), 'no code in the mail catcher');
      check(!(await signIn('it.nina', PASSWORD)), 'an account was made before the code');
      const wrong = await call(register, null, { step: 'verify', ...form(), code: code === '000000' ? '111111' : '000000' });
      check(wrong.status === 400 && /Wrong or expired code/.test(wrong.body.error), `wrong code: ${wrong.status} ${JSON.stringify(wrong.body)}`);
      const made = await call(register, null, { step: 'verify', ...form(), code });
      check(made.status === 201, `verify: ${made.status} ${JSON.stringify(made.body)}`);
      check(!!(await signIn('it.nina', PASSWORD)), 'it.nina cannot sign in');
      const t = (await db.query(`select t.full_name, t.contact_number, t.email, p.role from public.tenants t join public.profiles p on p.id = t.user_id where p.username = 'it.nina'`)).rows[0];
      check(JSON.stringify(t) === JSON.stringify({ full_name: 'IT Nina Cruz', contact_number: '0917 555 0101', email: 'it.nina@example.test', role: 'tenant' }), `record: ${JSON.stringify(t)}`);
    });

    await record(byId('BE-IT-677'), async () => {
      const send = (over) => call(register, null, { step: 'send', ...form({ username: 'it.joy', email: 'it.joy@example.test', fullName: 'IT Joy Lim', contactNumber: '0917 555 0102', ...over }) });
      const empty = await send({ email: '' });
      check(empty.status === 400 && /Please fill in every box/.test(empty.body.error), `empty: ${JSON.stringify(empty.body)}`);
      const caps = await send({ username: 'It.Joy' });
      check(caps.status === 400 && caps.body.error === 'Username must use small letters only.', `caps: ${JSON.stringify(caps.body)}`);
      const taken = await send({ username: 'it.ben' });
      check(taken.status === 409 && taken.body.error === 'That username is taken. Choose another one.', `taken: ${JSON.stringify(taken.body)}`);
      const used = await send({ email: 'IT.Nina@example.test' });
      check(used.status === 409 && used.body.error === 'Email has already been used', `used email: ${JSON.stringify(used.body)}`);
      await clearMail(mailUrl, 'it.joy@example.test');
      const first = await send({});
      check(first.status === 200, `first: ${first.status} ${JSON.stringify(first.body)}`);
      const again = await send({});
      check(again.status === 429 && again.body.wait >= 1 && again.body.wait <= 60, `again: ${again.status} ${JSON.stringify(again.body)}`);
      check((await latestCode(mailUrl, 'it.joy@example.test')) !== '' && (await mailCount(mailUrl, 'it.joy@example.test')) === 1, 'not exactly one email');
    });

    await record(byId('BE-IT-679'), async () => {
      const kim = form({ username: 'it.kim', email: 'it.kim@example.test', fullName: 'IT Kim Ong', contactNumber: '0917 555 0104' });
      await clearMail(mailUrl, kim.email);
      check((await call(register, null, { step: 'send', ...kim })).status === 200, 'kim send');
      const kimCode = await latestCode(mailUrl, kim.email);
      await makeUser('it.kim');
      const takenName = await call(register, null, { step: 'verify', ...kim, code: kimCode });
      check(takenName.status === 409 && takenName.body.error === 'That username is taken. Choose another one.', `username: ${takenName.status} ${JSON.stringify(takenName.body)}`);
      check((await db.query(`select 1 from auth.users where email = 'it.kim@santosbh.local'`)).rowCount === 1, 'a second it.kim login');

      const lee = form({ username: 'it.lee', email: 'it.lee@example.test', fullName: 'IT Lee Go', contactNumber: '0917 555 0105' });
      await clearMail(mailUrl, lee.email);
      check((await call(register, null, { step: 'send', ...lee })).status === 200, 'lee send');
      const leeCode = await latestCode(mailUrl, lee.email);
      await db.query(`update public.tenants set email = $1 where user_id = (select id from auth.users where email = 'it.ben@santosbh.local')`, [lee.email]);
      const usedEmail = await call(register, null, { step: 'verify', ...lee, code: leeCode });
      check(usedEmail.status === 409 && usedEmail.body.error === 'Email has already been used', `email: ${usedEmail.status} ${JSON.stringify(usedEmail.body)}`);
      check((await db.query(`select 1 from auth.users where email = 'it.lee@santosbh.local'`)).rowCount === 0, 'an it.lee login was made');
      await db.query(`update public.tenants set email = null where user_id = (select id from auth.users where email = 'it.ben@santosbh.local')`);
    });

    await record(byId('BE-IT-680'), async () => {
      const max = form({ username: 'it.max', email: 'it.max@example.test', fullName: 'IT Max Uy', contactNumber: '0917 555 0106' });
      await clearMail(mailUrl, max.email);
      check((await call(register, null, { step: 'send', ...max })).status === 200, 'max send');
      const code = await latestCode(mailUrl, max.email);
      const wrongCode = code === '000000' ? '111111' : '000000';
      const answers = [];
      for (let i = 0; i < 5; i++) answers.push((await call(register, null, { step: 'verify', ...max, code: wrongCode })).body.error);
      check(answers.slice(0, 4).every((a) => /Wrong or expired code/.test(a)) && answers[4] === 'Too many wrong tries. Send a new code.', `answers: ${JSON.stringify(answers)}`);
      const right = await call(register, null, { step: 'verify', ...max, code });
      check(right.status === 400 && right.body.error === 'Too many wrong tries. Send a new code.', `right code after 5: ${right.status} ${JSON.stringify(right.body)}`);
      check((await db.query(`select 1 from auth.users where email = 'it.max@santosbh.local'`)).rowCount === 0, 'an it.max login was made');
    });

    await record(byId('BE-IT-683'), async () => {
      const forgot = await load('/api/account/forgot.ts');
      const email = 'it.ben@example.test';
      const benTenant = (await db.query(`select t.tenant_id from public.tenants t join auth.users u on u.id = t.user_id where u.email = 'it.ben@santosbh.local'`)).rows[0].tenant_id;
      await db.query(`update public.tenants set email = $1 where tenant_id = $2`, [email, benTenant]);
      const current = (await signIn('it.ben', PASSWORD)) ? PASSWORD : 'it-new-2026';
      await clearMail(mailUrl, email);
      const sent = await call(forgot, null, { step: 'send', who: email });
      check(sent.status === 200 && sent.body.message === 'If the account has an email, a code was sent to i***@example.test. It works for 10 minutes.', `send: ${sent.status} ${JSON.stringify(sent.body)}`);
      const code = await latestCode(mailUrl, email);
      check(/^\d{6}$/.test(code), 'no code in the mail catcher');
      const wrong = await call(forgot, null, { step: 'reset', who: 'it.ben', code: code === '000000' ? '111111' : '000000', password: 'it-forgot-2026', confirmPassword: 'it-forgot-2026' });
      check(wrong.status === 400 && !!(await signIn('it.ben', current)), `wrong code: ${wrong.status}`);
      const done = await call(forgot, null, { step: 'reset', who: 'it.ben', code, password: 'it-forgot-2026', confirmPassword: 'it-forgot-2026' });
      check(done.status === 200, `reset: ${done.status} ${JSON.stringify(done.body)}`);
      check(!!(await signIn('it.ben', 'it-forgot-2026')), 'the new password does not sign in');
      check(!(await signIn('it.ben', current)), 'the old password still signs in');
      const logs = (await db.query(`select new_data from public.activity_logs where table_name = 'auth_password' and new_data->>'password' = 'reset by email code' and record_id = $1`, [String(benTenant)])).rows;
      check(logs.length === 1 && !JSON.stringify(logs).includes('it-forgot-2026'), `log rows: ${JSON.stringify(logs)}`);
    });

    await record(byId('BE-IT-684'), async () => {
      const forgot = await load('/api/account/forgot.ts');
      const SAME = 'If the account has an email, a code was sent to it. It works for 10 minutes.';
      await clearMail(mailUrl, 'nobody.here@example.test');
      const unknown = await call(forgot, null, { step: 'send', who: 'nobody.here' });
      check(unknown.status === 200 && unknown.body.message === SAME, `unknown: ${JSON.stringify(unknown.body)}`);
      const carl = (await db.query(`select t.tenant_id, p.id from public.tenants t join public.profiles p on p.id = t.user_id where p.username like 'it.carl%'`)).rows[0];
      await db.query(`update public.tenants set email = 'it.carl@example.test', status = 'inactive' where tenant_id = $1`, [carl.tenant_id]);
      await db.query(`update public.profiles set status = 'inactive' where id = $1`, [carl.id]);
      await clearMail(mailUrl, 'it.carl@example.test');
      const inactive = await call(forgot, null, { step: 'send', who: 'it.carl@example.test' });
      check(inactive.status === 200 && inactive.body.message === SAME, `inactive: ${JSON.stringify(inactive.body)}`);
      check((await mailCount(mailUrl, 'it.carl@example.test')) === 0, 'an inactive account got an email');
      await makeUser('it.joy2');
      const noEmail = await call(forgot, null, { step: 'send', who: 'it.joy2' });
      check(noEmail.status === 409 && noEmail.body.error === 'This account has no email. Ask the owner to reset your password.', `no email: ${JSON.stringify(noEmail.body)}`);
    });

    await record(byId('BE-IT-678'), async () => {
      const { error } = await anon().auth.signUp({ email: 'it.skip@santosbh.local', password: PASSWORD });
      check(!!error && /not allowed|disabled/i.test(error.message), `sign-up was not refused: ${error?.message}`);
      check((await db.query(`select 1 from auth.users where email = 'it.skip@santosbh.local'`)).rowCount === 0, 'a login was made');
    });

    await record(byId('BE-IT-688'), async () => {
      const ben = (await db.query(`select t.tenant_id, p.id from public.tenants t join public.profiles p on p.id = t.user_id where p.username = 'it.ben'`)).rows[0];
      await db.query(`update public.tenants set full_name = 'IT Ben Uy', contact_number = '0917 555 0201', status = 'active' where tenant_id = $1`, [ben.tenant_id]);
      const send = (over) => call(register, null, { step: 'send', ...form({ username: 'it.ana', email: 'it.ana@example.test', fullName: 'IT Ana Ko', contactNumber: '0917 555 0202', ...over }) });
      const name = await send({ fullName: 'it ben  UY' });
      check(name.status === 409 && name.body.error === 'Full name has already been used', `name: ${JSON.stringify(name.body)}`);
      const contact = await send({ contactNumber: '0917-555-0201' });
      check(contact.status === 409 && contact.body.error === 'Contact number has already been used', `contact: ${JSON.stringify(contact.body)}`);
      await db.query(`update public.tenants set status = 'inactive' where tenant_id = $1`, [ben.tenant_id]);
      await clearMail(mailUrl, 'it.ana@example.test');
      const freed = await send({ fullName: 'IT Ben Uy', contactNumber: '0917 555 0201' });
      check(freed.status === 200 && (await latestCode(mailUrl, 'it.ana@example.test')) !== '', `freed: ${freed.status} ${JSON.stringify(freed.body)}`);
      await db.query(`update public.tenants set status = 'active' where tenant_id = $1`, [ben.tenant_id]);
    });

    await record(byId('BE-IT-689'), async () => {
      const f = form({ username: 'it.room', email: 'it.room@example.test', fullName: 'IT Room Tan', contactNumber: '0917 555 0203' });
      await clearMail(mailUrl, f.email);
      check((await call(register, null, { step: 'send', ...f })).status === 200, 'send');
      check((await call(register, null, { step: 'verify', ...f, code: await latestCode(mailUrl, f.email) })).status === 201, 'verify');
      const t = (await db.query(`select t.tenant_id from public.tenants t join public.profiles p on p.id = t.user_id where p.username = 'it.room'`)).rows[0].tenant_id;
      const room = (await db.query(`select room_id from public.rooms r where status <> 'inactive' and capacity > public.room_occupants(room_id) order by room_id limit 1`)).rows[0].room_id;
      const ownerClient = createClient(local.apiUrl, local.anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${ownerToken}` } } });
      const { error } = await ownerClient.rpc('assign_registered_tenant', { p_tenant_id: t, p_room_id: room, p_date_started: '2026-10-19' });
      check(!error, `assign: ${error?.message}`);
      const roomToken = await signIn('it.room', PASSWORD);
      const mine = createClient(local.apiUrl, local.anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${roomToken}` } } });
      const { data } = await mine.from('room_assignments').select('room_id, date_ended');
      check(JSON.stringify(data) === JSON.stringify([{ room_id: Number(room), date_ended: null }]), `stays: ${JSON.stringify(data)}`);
    });

    // ---------------------------------------------------------------- M31 Clear Storage
    const storageApi = await load('/api/admin/storage.ts');
    // A tenant with a live session (it.ben was signed out by the password reset in BE-IT-657).
    const tenantToken = await signIn('it.carl2', PASSWORD);
    await record(byId('BE-IT-700'), async () => {
      const owner = (await db.query(`select id from auth.users where email = 'it.owner@santosbh.local'`)).rows[0].id;
      const ub = (await db.query(`insert into public.utility_bills (billing_month, meter_type, amount, photo_path, entered_by) values ('2020-01-01', 'rest_house', 900, 'it-2020-01/rest.webp', $1) returning utility_bill_id`, [owner])).rows[0].utility_bill_id;
      const up = await service.storage.from('utility-bills').upload('it-2020-01/rest.webp', Buffer.from('it photo'), { contentType: 'image/webp', upsert: true });
      check(!up.error, `upload: ${up.error?.message}`);
      check((await call(storageApi, tenantToken, { month: '2020-01' })).status === 403, 'a tenant was not refused');
      const r = await call(storageApi, ownerToken, { month: '2020-01' });
      check(r.status === 200 && r.body.proofs === 0 && r.body.billPhotos === 1, `owner: ${r.status} ${JSON.stringify(r.body)}`);
      const { data: left } = await service.storage.from('utility-bills').list('it-2020-01');
      check((left ?? []).length === 0, `the file is still in Storage: ${JSON.stringify(left)}`);
      check((await db.query(`select 1 from public.cleared_files where bucket_id = 'utility-bills' and path = 'it-2020-01/rest.webp'`)).rowCount === 1, 'not in cleared_files');
      check((await db.query(`select 1 from public.utility_bills where utility_bill_id = $1`, [ub])).rowCount === 1, 'the bill row is gone');
      check((await db.query(`select 1 from public.activity_logs where table_name = 'storage_files' and action = 'delete' and record_id = '2020-01' and actor_id = $1`, [owner])).rowCount === 1, 'no history row');
      check((await call(storageApi, ownerToken, { month: '2020-01' })).status === 404, 'a cleared month was offered again');
      const now = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }).slice(0, 7);
      check((await call(storageApi, ownerToken, { month: now })).status === 400, 'the current month was not refused');
      check((await call(storageApi, ownerToken, { month: '2020-13' })).status === 400, 'a bad month was not refused');
    });

    // ---------------------------------------------------------------- M30 Backups
    const backupsApi = await load('/api/admin/backups.ts');
    await record(byId('BE-IT-701'), async () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'santos-backups-'));
      const before = process.env.BACKUP_DIR;
      process.env.BACKUP_DIR = dir;
      try {
        const { dumpTables } = await vite.ssrLoadModule('/lib/backup.ts');
        const { dump, error } = await dumpTables(service);
        check(!error, `dump: ${error}`);
        mkdirSync(path.join(dir, 'backups'));
        writeFileSync(path.join(dir, 'backups', 'santos-bh-2020-01-01.json'), JSON.stringify({ ...dump, rooms: undefined }));
        writeFileSync(path.join(dir, 'backups', 'santos-bh-2020-01-02.json'), JSON.stringify(dump));
        check((await call(backupsApi, tenantToken, { action: 'list' })).status === 403, 'a tenant was not refused');
        const list = await call(backupsApi, ownerToken, { action: 'list' });
        check(list.status === 200 && list.body.backups.map((b) => b.day).join(',') === '2020-01-02,2020-01-01' && list.body.backups.every((b) => b.size > 0), `list: ${JSON.stringify(list.body)}`);
        const down = await call(backupsApi, ownerToken, { action: 'download', day: '2020-01-02' });
        check(down.status === 200 && down.body.name === 'santos-bh-2020-01-02.json' && down.body.content === readFileSync(path.join(dir, 'backups', 'santos-bh-2020-01-02.json'), 'utf8'), 'the download differs from the file');
        const good = await call(backupsApi, ownerToken, { action: 'check', day: '2020-01-02' });
        const changed = (good.body.tables ?? []).filter((t) => t.backup !== t.now);
        check(good.status === 200 && good.body.ok && good.body.tables.length === Object.keys(dump).length && changed.length === 0, `check: ${JSON.stringify(good.body)}`);
        const bad = await call(backupsApi, ownerToken, { action: 'check', day: '2020-01-01' });
        check(bad.status === 200 && !bad.body.ok && bad.body.missing.join(',') === 'rooms', `broken: ${JSON.stringify(bad.body)}`);
        check((await call(backupsApi, ownerToken, { action: 'download', day: '2019-12-31' })).status === 404, 'an unknown day was not 404');
        check((await call(backupsApi, ownerToken, { action: 'check', day: '../etc' })).status === 400, 'a bad day was not 400');
      } finally {
        if (before === undefined) delete process.env.BACKUP_DIR;
        else process.env.BACKUP_DIR = before;
        rmSync(dir, { recursive: true, force: true });
      }
    });
  } finally {
    await vite.close();
    await cleanup(db);
  }
}

// Removes every temporary account and tenant record these tests made (and their history rows).
async function cleanup(db) {
  const tenants = (await db.query(`select tenant_id from public.tenants where full_name like 'IT %' or user_id in (select id from auth.users where email like 'it.%@santosbh.local')`)).rows.map((r) => r.tenant_id);
  if (tenants.length) {
    // M27: it.room gets a room, and with it a bill for the month (M18).
    await db.query(`delete from public.monthly_bills where tenant_id = any($1)`, [tenants]);
    await db.query(`delete from public.room_assignments where tenant_id = any($1)`, [tenants]);
    await db.query(`delete from public.activity_logs where tenant_id = any($1)`, [tenants]);
    await db.query(`delete from public.tenants where tenant_id = any($1)`, [tenants]);
  }
  await db.query(`delete from public.activity_logs where table_name = 'tenants' and new_data->>'full_name' like 'IT %'`);
  // M31: the January 2020 test bill, its cleared file and their history rows.
  const ub = (await db.query(`select utility_bill_id from public.utility_bills where photo_path like 'it-2020-01/%'`)).rows.map((r) => String(r.utility_bill_id));
  await db.query(`delete from public.activity_logs where (table_name = 'utility_bills' and record_id = any($1)) or (table_name = 'storage_files' and record_id = '2020-01')`, [ub]);
  await db.query(`delete from public.utility_bills where photo_path like 'it-2020-01/%'`);
  await db.query(`delete from public.cleared_files where path like 'it-2020-01/%'`);
  await db.query(`delete from auth.users where email like 'it.%@santosbh.local'`);
  await db.query(`delete from private.email_codes where email like 'it.%'`);
}
