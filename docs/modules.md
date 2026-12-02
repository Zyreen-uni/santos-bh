# Modules

Build them in this order. Each module lists its requirements, its flowchart page, its design files, and the checks it must pass. "Done" means every check below is a passing automated test, the reviewer says PASS, `npm run verify` is green, and the work is committed.

## M0 Setup and the gate
- Scaffold: Vite + React + TypeScript, Tailwind CSS v4 with the tokens from docs/design.md, React Router, `@supabase/supabase-js`, TanStack Query, `motion`, `lucide-react`, `clsx`, `tailwind-merge`, `cn()` in src/lib/utils.ts, `@` alias to src.
- Tooling: ESLint, `tsc --noEmit`, Vitest + Testing Library, Playwright (Chromium only), Prettier.
- Supabase local: `npx supabase init`, copy the two migrations from docs/reference/supabase/supabase/migrations/, `npx supabase start`, `npx supabase db reset`.
- Port docs/reference/supabase/tests/db.test.js to `tests/db/` so it runs against the local Supabase database (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`) without the stub. Keep all 52 checks. Each test runs in a transaction that rolls back.
- Copy api/, lib/, client/ helpers and vercel.json from docs/reference/supabase/ into the repo. Convert to TypeScript only if the tests stay green.
- Add a small Vite dev plugin that serves the files in api/ at /api/* so e2e tests work without the Vercel CLI.
- scripts/seed.mjs from docs/sample-data.md. `npm run seed` resets and seeds.
- package.json scripts exactly as in CLAUDE.md, including `verify`.
- Install the motion primitives listed in docs/design.md.
- Prove the gate: break one unit test on purpose, try to stop, confirm the Stop hook blocks you, fix it, confirm it lets you continue. Write what happened in docs/NOTES.md.
- Checks: `npm run verify` green, the 52 db checks pass, a smoke e2e test opens the Login page at the three widths.

## M1 Login, Register and the app shell (FR-016, FR-005 register, NFR-003)
- Flowchart page 1. Design: C-Login, C-Register, C-Phone.
- Login with username and password. Register with full name, username, contact number, password, confirm password. One validation message per form, loop back to input.
- Route by role to /admin or /tenant. Guard every route. A tenant who opens /admin goes to /tenant.
- Shells: admin sidebar, tablet rail, phone top bar with menu. Tenant shell the same. Active pill uses animated-background.
- Checks: login success for owner and tenant, wrong password message, register a new tenant then log in, route guards, shells at 3 widths.

## M2 Manage Rooms (FR-001, FR-002, FR-003)
- Flowchart page 3. Design: Rooms-B (cards by building, Edit Room form, rent read-only).
- Add, view, edit, deactivate rooms. Capacity max 8. Show occupancy, beds left, rent per tenant from Settings.
- Checks: add room, capacity over 8 refused, deactivate, occupancy count matches seed, tenant cannot write rooms (RLS).

## M3 Manage Tenants and Tenant Manager (FR-004, FR-005, FR-006, FR-023)
- Flowchart page 4. Design: Tenants-B (grouped by room, Add Tenant, profile, rental history).
- Add tenant with room, search, edit, mark inactive, assign room (full room refused), rental history, create login (api/admin/accounts).
- Assign the tenant manager. Only one at a time. Marking that tenant inactive ends the role.
- Checks: each action above, 9th tenant in a room refused, manager swap, inactive manager loses access, tenant cannot read another tenant (RLS).

## M4 Settings (FR-022)
- Flowchart page 7. Design: Set-C (setting rows and pickers, due day 1 to 28, "Change Monthly Rent?" popup).
- Checks: rent change needs confirm, cancel keeps old rent, due day outside 1 to 28 refused, existing bills keep old rent, next month uses new rent.

## M5 Utility Billing (FR-019, FR-020, FR-021, FR-024, NFR-006)
- Flowchart page 6. Design: Util-A (one form with a live split, Bills Generated note, Invalid Input on phone).
- Manager or owner enters the peso bill for each room meter and the rest house meter and uploads a photo of each (shrink first with client/photos.js). Save calls `save_utility_bills`, which makes the monthly bills.
- Non-managers see "For the Tenant Manager Only". All tenants can view the amounts and photos.
- Checks: the October sample gives the exact shares in docs/sample-data.md, empty room 203 makes no electric bill, owner correction updates bills, non-manager tenant cannot save (RLS), photo over 1 MB refused.

## M6 Manage Payments (FR-007, FR-009, FR-011, FR-026)
- Flowchart page 5. Design: Pay-A (table, status tabs with counts, View Proof dialog, Download GCash Proofs sheet).
- Verify a proof (`verify_payment`), which makes a receipt OR-xxxxxx. Reject a proof. Record a cash payment. Search.
- Download one proof or the month as a ZIP with a CSV (client/proofDownloads.js).
- Checks: tab counts match seed, verify makes the next OR number, reject sets Unpaid, overdue after due day, ZIP holds files plus CSV with the right names.

## M7 Manage Concerns, admin (FR-013)
- Flowchart page 8. Design: Con-B (inbox, chat-style conversation, status menu on top).
- Checks: reply shows in the tenant view, status change logged, "Response Sent" note.

## M8 Manage Announcements, admin (FR-014)
- Flowchart page 9. Design: Ann-A (table, Create Announcement popup, Draft and Published chips).
- Checks: create draft, publish, edit, delete with confirm, "Please Fill All Fields", tenants never see drafts (RLS).

## M9 Admin Dashboard (FR-017)
- Flowchart page 2. Design: Admin-A.
- Counts for rooms, tenants, pending and overdue payments, recent concerns, latest announcement, storage used from `storage_usage()` with a warning at 80%.
- Checks: counts match seed, warning shows when usage is 80% or more (mock the rpc).

## M10 Tenant Dashboard (FR-017, FR-021)
- Flowchart page 10. Design: Ten-A (sidebar and rail), Ten-A-Phone (8 tiles), Ten-A-Phone-Carla.
- Bill card with rent, electric share, water share, total, due date. Status chip at the bottom right of the card. Utility Billing in the menu for all, with a Manager tag for the manager.
- Checks: Maria sees ₱1,830 Pending, Rina sees Unpaid, Carla sees "For the Tenant Manager Only" on Utility Billing.

## M11 My Profile and My Room (FR-018)
- Flowchart page 11. Design: Prof-C (profile and room side by side, 8 bed slots), Prof-C-Phone-Photo.
- Edit profile, change and remove photo (avatars bucket, own folder, 512 px).
- Checks: edit saves and is logged, photo upload and remove, tenant cannot write another tenant's avatar (RLS), room shows 8 slots with the right number taken.

## M12 My Payments (FR-008, FR-010)
- Flowchart page 12. Design: MyPay-A (bill card, history table, Submit GCash Proof popup, Payment Proof Sent).
- Checks: submit proof sets Pending, file over 1 MB refused, receipt view after verify, tenant sees only own payments (RLS).

## M13 My Concerns and Announcements (FR-012, FR-015)
- Flowchart page 13. Design: MyCon-C (one page with tabs).
- Checks: submit concern makes the next C-xxxx id, sees admin reply and status, sees only published announcements.

## M14 History Logs (FR-025)
- Flowchart page 14. Design: Log-C (table and Log Details panel with old and new values side by side).
- Checks: owner sees all logs, tenant sees only own, filters work, details show old and new values.

## M15 Logout (FR-016)
- Flowchart page 15. Design: Out-A (confirm popup, then Login with "Logged Out Successfully").
- Checks: cancel keeps the session, confirm ends it, back button does not reopen a protected page.

## M16 Crons, backups and storage (NFR-005, NFR-006)
- api/cron/backup and api/cron/shrink-photos with CRON_SECRET check, vercel.json schedules.
- Checks: unit tests with mocked Blob and Supabase clients: wrong secret gets 401, backup keeps 30 days plus the 1st of each month, shrink keeps the same path.

## M17 Final pass
- Full e2e run of every user story in docs/requirements.md at the three widths.
- Accessibility: axe check on every page with no serious issues, keyboard use of every dialog.
- Security review: no service role key in src/, every table has RLS, every bucket is private.
- Write docs/REQUIREMENTS-MATRIX.md: each FR and NFR, the test files that prove it, and pass status.
- Then stop for the human: deployment needs their Supabase and Vercel accounts (see CLAUDE.md, Human checkpoints).

## M18 Monthly bills without the utility entry (FR-027, FR-020, FR-021)
- Flowchart pages 6 and 12. Design: Util-A, MyPay-A. No new screens. One new notice line on Utility Billing.
- New migration (for example `20261031000000_bill_snapshot.sql`):
  - `monthly_bills.in_split boolean not null default true`.
  - Replace `generate_monthly_bills(p_month)`:
    - Allow the owner, the manager, the service role and `session_user = 'postgres'` (same check as `refresh_overdue`).
    - Insert missing bills for active tenants with a current room. If the month already has bills, new ones get
      `in_split = false`, `electric_share = 0`, `water_share = 0`.
    - On conflict, never change `room_id`. Update shares only for `in_split` bills that have no verified or pending
      payment. Room count = `in_split` bills of that month and room. Water count = `in_split` bills of the month.
    - Keep the return type `integer` and the same signature for `generate_monthly_bills` and `save_utility_bills`.
      The 52 reference db checks rely on them, and they must stay unchanged and green.
    - Add `bills_kept(p_month date)` (owner or manager only): per room, how many bills of the month have a verified
      or pending payment. Utility Billing calls it after a save to show the skipped notice.
  - Add a trigger on `room_assignments` insert: if the tenant has no bill for the current Manila month and that month
    already has bills, insert the joiner bill at once.
- api/cron/backup.ts: run `generate_monthly_bills` for the current Manila month before `refresh_overdue`.
- Checks (db tests in tests/db/extra.mjs, named "M18 ..."):
  - With no utility bills saved, the cron call creates a rent-only bill for every active tenant with a room.
  - Saving utility bills after that fills the shares, and the room bill splits evenly among `in_split` bills.
  - A tenant added mid-month gets rent only, `in_split = false`, and the other shares do not change.
  - A tenant marked inactive mid-month keeps the bill. A re-save keeps the remaining roommates' shares on the
    snapshot count, so the room's shares still add up to the room bill (to the centavo after rounding).
  - A tenant moved mid-month keeps the old room on that month's bill.
  - A re-save never changes a bill with a verified or pending payment, and reports it as skipped.
  - A tenant cannot run `generate_monthly_bills`.
- Unit test for the cron order (generate before refresh_overdue). An e2e check that Utility Billing shows the skipped notice.

## M19 Password reset and change (FR-028, NFR-003)
- Flowchart pages 4 and 11. Design: Tenants-B (profile panel), Prof-C (Edit Profile). Reuse the existing Modal, Field
  and popup styles. Words: "Reset Password", "Change Password", "Current Password", "New Password",
  "Confirm New Password", "Password Changed".
- api/admin/password.ts: `POST { tenantId, password }`. `requireAdmin`, password at least `MIN_PASSWORD`, tenant must
  have a login and be active. `admin().auth.admin.updateUserById(user_id, { password })`. Write one row to
  `activity_logs` (action `update`, table_name `auth_password`, record_id the tenant id, tenant_id set, no password
  in old_data or new_data). Same error style as api/admin/accounts.ts.
- Tenants page: "Reset Password" button on a tenant with a login. Popup with New Password and Confirm New Password.
- My Profile: "Change Password" in Edit Profile. Check the current password with `signInWithPassword`, then
  `supabase.auth.updateUser({ password })`. One validation message per form, as in the other forms.
- Add the owner's own recovery steps to the README (Supabase dashboard > Authentication > Users > the owner > reset).
- Checks:
  - Unit tests for api/admin/password.ts: 401 without a session, 403 for a tenant, 400 short password, 404 unknown
    tenant, 409 tenant without a login, 200 success, and the log row has no password text.
  - e2e at the three widths: the owner resets Ben's password, Ben logs in with the new one and not the old one.
  - e2e: a tenant changes their password with the right current password, and gets the error with a wrong one.
  - tests/unit/security.test.ts still passes (the service role stays in api/).

## M20 Docs sync (no code)
The live app has features the paper and docs/requirements.md do not name. Add them as FRs so the paper, the matrix
and the app match:
- FR-029: the admin records a cash or GCash payment directly and the receipt is made at once (`record_payment`).
- FR-030: concerns work as a conversation between the tenant and the admin (`concern_messages`).
- FR-031: a tenant changes their own username (api/account/username).
- FR-032: a tenant sees their roommates and the 8 bed spaces of their room (`my_roommates`).
- FR-033: the admin sets the GCash account name and number in Settings, and tenants see it on My Payments.
- Check each one against the code before adding it. Fix the wording if the code differs.
- Update docs/REQUIREMENTS-MATRIX.md with FR-027 to FR-033 and the tests that prove them.
- Write docs/PAPER-CHANGES.md for the human: the new FR rows, the ERD changes (concern_messages,
  `monthly_bills.in_split`, the GCash settings columns and every other column the migrations after
  20261019010000 added), and the DFD and flowchart pages that need a new box or arrow.
- Checks: every FR in docs/requirements.md has a row in the matrix with at least one test file.

## M21 Back-end tests and report (QA hand-off)
Scope: api/, lib/, supabase/migrations, tests/db, tests/unit for the back end, tests/catalog, scripts/backend-report.mjs.
No React components and no e2e tests change in this module. Keep the 52 reference checks unchanged.
- Part A, unit tests (Vitest, Supabase and Vercel Blob mocked), success and every error path:
  - api/admin/accounts: 405, 401, 403 tenant, 400 bad username, 400 short password, 404, 409 has a login, 409 taken, 201.
  - api/admin/password: the same cases, plus no password text in the log row.
  - api/account/username: 401, 400 bad format, 403 inactive, 409 taken, profile rolled back when the email update fails, 200.
  - api/cron/backup: 401 wrong or missing secret, closed when CRON_SECRET is unset, generate_monthly_bills then
    refresh_overdue, every table saved, 30 days plus each 1st kept, Manila date in file names.
  - api/cron/shrink-photos: 401, same path, 400 px WebP, skips photos in archived_photos, records both sizes.
  - lib/: loginEmail, USERNAME, timing-safe secret check, retention rule, HttpError, requireAdmin.
- Part B, integration tests (real local Supabase, tests/db, each test rolled back):
  1. Schema rules: capacity 1 to 8, unique room numbers, due day 1 to 28, rent above 0, one current room per tenant,
     one tenant manager, utility meter rules, a GCash payment needs a proof and a reference.
  2. Row level security matrix: every table and bucket, select/insert/update/delete as owner, tenant manager,
     tenant, another tenant and anon, with the exact allowed and refused results.
  3. Every rpc function: success, refusal for the wrong role, bad input.
  4. Every trigger: handle_new_user (both paths), guard_tenant_update, on_tenant_inactive, on_payment_submitted,
     log_change on every logged table, room rules, announcement published_at, the M18 joiner bill.
  5. Billing math end to end: totals, even split, rounding to the centavo, snapshot after mid-month changes, overdue,
     receipt numbers OR-000001 upward with no gaps.
  6. History logs: one row per change with actor, action, old and new values; a tenant reads only their own; nobody
     edits or deletes a log.
  7. API integration: api/admin/accounts, api/admin/password and api/account/username against the local Supabase
     with no mocks, checking the database and auth state after each call.
- Part C, IDs and catalog: BE-UT-001 upward (unit) and BE-IT-001 upward (integration) at the start of every back-end
  test title. tests/catalog/backend.json: id, level, requirement, module, description, input or steps, expected
  result in plain English. A check fails when a test has no catalog entry or an entry has no test.
- Part D, the Word report: devDependency "docx", scripts/backend-report.mjs, npm script "report:backend" (runs the
  back-end unit and integration tests, then builds reports/Backend-Test-Report.docx from reports/vitest.json,
  reports/db.json with each test's id, status, duration and error, and tests/catalog/backend.json; no result typed by
  hand). Contents in order: cover, scope, summary, unit table, integration table, access control matrix, requirement
  coverage, defects found and fixed, notes for QA, sign-off. Letter size, landscape tables, Arial 11 pt, repeated
  table headers, Pass in green and Fail in red. Open the file after building it and check every table has rows, every
  Status cell is filled and the totals match the summary.
- Prepared by: Gillado, Jhon Michael V., Back-End Developer. Submitted to: Castillo, Zyreen Mae M., Quality Assurance.
  Approved by: Mayores, Darylle F., Project Manager.

## M22 Backup restore (NFR-005)
Scope: api/cron/backup.ts, lib/, scripts/restore.mjs, tests/db, tests/unit, tests/catalog. No React or e2e changes.
NFR-005 says records must survive a system failure, so a backup has to load back into a database.
- The daily backup saves every table of the public schema (archived_photos was missing). A check fails when a table
  in the database is not in the backup list.
- scripts/restore.mjs, npm script "restore": `npm run restore -- <backup file> [--replace]` loads a backup file
  (backups/santos-bh-<date>.json, downloaded from Vercel Blob) into the database in DATABASE_URL (the local Supabase
  when it is not set). All or nothing in one transaction. While it loads, the app's triggers are off, so no history
  log rows, joiner bills or guards run on restored rows; they are on again after. The ID counters and the receipt
  number counter continue after the highest restored value.
- It refuses, and changes nothing: a database that already has app data (unless --replace), a file with a table the
  database does not have or a table that is not a list of rows, and profiles whose login is not in the database.
- A table missing from the file (an older backup) is left empty and named in the output.
- Checks: unit tests for the file checks and the load order (parents before children); integration tests that back
  up the seeded local database through the real backup code, empty it, restore it, and find every row of every table
  exactly as before; the counters and triggers work after; each refusal changes nothing.
- Not covered (the human decides): the login accounts and the photos in Storage are not in the backup.

## M23 Enter key on Login and Register (NFR-001, FR-016, FR-005)
Asked by the human on 2026-11-05. Scope: src/components/AuthCard.tsx, LoginPage, RegisterPage, a small helper, tests.
- Enter in a box moves the cursor to the next empty box (after this one, then from the top). The optional Email box
  counts as a box to visit but never holds the form back.
- When every required box is filled, Enter logs in or registers, as the button does (the same checks and messages).
- Enter on a button (show password, OK in a popup) keeps its own meaning.
- Phone keyboards: the Enter key reads "Next" on every box except the last, which reads "Go".
- Checks: unit tests for the rule and for both pages; e2e on laptop, tablet and phone: log in and register with the
  keyboard only, Enter in an empty Username moves to Password with no error popup.

## M24 Login with username or email (FR-034, FR-016, FR-031, FR-005)
Asked by QA (Castillo) on 2026-11-20. Scope: migration 20261120000000_email_login.sql, LoginPage, Settings, the
taken-username message, tests.
- Login asks for "Username or Email". Text with "@" is turned into its username by `login_username()` (tenant email
  or the owner's email, any letter case), then signs in as before. Unknown email: "Invalid Username or Password".
- One account per email (unique index on lower(tenants.email)). Register, Edit Tenant and My Profile refuse a used
  email with "Email has already been used".
- Settings has "Your Email" (billing_settings.owner_email) for the owner's email login and Forgot Password.
- A taken username reads "Username has already been taken" on Register, Create Login and My Profile.
- Login shows a "Forgot password?" link (M26).
- Checks: db tests for login_username, the unique email, owner_email and change_username; unit tests for the Login
  page and the checks; e2e: tenant and owner log in by email, unknown email refused, used email refused.

## M25 Register with an email code (FR-035, FR-005)
Asked by QA on 2026-11-20. Scope: migration for the codes, lib/otp.ts, lib/mail.ts, api/account/register-*.ts,
RegisterPage, tests.
- Every box on Register is required, email too. A username with capital letters is refused: "Username must use small
  letters only." Register checks the form, the username and the email, then emails a 6-digit code.
- Step 2 "Verify your email": the code, Verify, Resend code (after 60 s), Back. A right code creates the account
  (service role, so the existing trigger makes the profile and tenant record); then "Registration Successful".
- Codes: hashed, 10 minutes, 5 tries, newest wins, one send per 60 s per email. Stored in private.email_codes, only
  reachable through service-role functions. Public sign-up in Supabase Auth is turned off, so Register cannot skip it.
- Mail: nodemailer with SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM (Gmail in production, api only). Local:
  the Supabase mail catcher (Mailpit) on SMTP 55325, read by the tests on 55324.
- Checks: unit (otp, mail text, page steps), api/db (wrong, expired, 5 tries, reuse, cooldown, taken between steps),
  e2e reads the code from Mailpit.

## M26 Forgot Password with an email code (FR-036, FR-028)
Asked by QA on 2026-11-20. Scope: ForgotPasswordPage, api/account/forgot-*.ts, tests.
- "Forgot password?" on Login opens /forgot-password in the same card. Step 1 "Username or Email", Send Code.
  Step 2 the code, New Password, Confirm New Password, Reset Password. Then "Password Changed" and Login.
- The answer to Send Code is the same whether or not the account exists. An account with no email is told to ask
  the owner. An inactive account gets no code.
- The reset is written to the history logs without the password.
- Checks: unit, api/db (as M25, plus the old password stops working), e2e full flow on the 3 widths.

## M27 Add Tenant from registered accounts, unique tenant details (FR-037, FR-005, FR-007)
Asked by QA on 2026-11-20, scope set by the human on 2026-11-21. Scope: migration, TenantsPage, api/admin/accounts.ts,
api/admin/password.ts, register checks, tests.
- Add Tenant lists the registered accounts that have no room yet (search by name or username), then Room and Date
  Started. Saving gives that tenant the room; no new tenant record and no login is made by the owner.
- Create Login and Reset Password are gone from Manage Tenants (buttons and api functions removed, with their tests
  replaced). Forgot Password (M26) is the way back in.
- No two active tenants share a full name (any letter case and spaces), an email or a contact number (digits only).
  Register, Edit Tenant and My Profile refuse a used one with "Full name has already been used", "Email has already
  been used" or "Contact number has already been used". Marking a tenant inactive frees them.
- Checks: db tests for the unique rules (active only) and the room assignment; unit tests; e2e: a new tenant registers,
  the owner adds them to a room, they see the room; used name, email and number refused.

## M28 Create Login and Reset Password back on the tenant profile (FR-005, FR-028)
Asked by the human on 2026-11-21: nothing is removed from the QA test cases, and every case passes on the system.
Scope: api/admin/accounts.ts, api/admin/password.ts (from before M27), TenantsPage, seed, tests.
- The owner's tenant profile shows Create Login for an active record with no login and Reset Password for an active
  tenant with a login. Both stay off the Manage Tenants list. Add Tenant works both ways: type a new tenant (add_tenant, back in
  migration 20261122000000_qa_testcases.sql) or pick a registered tenant (M27).
- QA wording and UI from "TestCase 1 - revised.xlsx" (see docs/decisions.md 2026-11-22): Logout?, Assign Tenant
  Manager?, taken username text, overpayment text, payments search by receipt #, Receipt and Download on a row,
  Download all for the month, Save on Edit Announcement, proof types text, Subject stops at 150 with a message,
  full rooms "(full)", Back on the tenant profile and on Utility Billing at every width.
- Create Login refuses an inactive record, a taken username ("That username is taken. Choose another one.") and bad input; the
  new login is linked to the record and can sign in, then the tenant shows in Add Tenant. Reset Password: the new
  password signs in, the old one does not, one history row without the password.
- The sample data gets one older record with no login and no room (Fe Ramos), so Create Login can be tried.
- Checks: unit tests BE-UT-001 to 016 back plus BE-UT-072 (inactive); api tests BE-IT-656, 657 back; e2e: Create
  Login for Fe Ramos then Add Tenant, owner Reset Password, a tenant cannot use the owner API.

## M29 Manage Accounts in Settings (FR-038)
Asked by the human on 2026-11-23: in Settings the owner selects, edits and deletes accounts.
Scope: migration 20261123000000_manage_accounts.sql, src/lib/manageAccounts.ts, src/components/ManageAccounts.tsx,
SettingsPage, tests.
- Settings > Manage Accounts opens one popup: the tenant logins (search name or username, Active / Deleted with
  counts). Selecting one shows Status, Room, Contact #, Email, Tenant Manager and Edit, Delete or Restore,
  Delete Permanently (only with no history), Back.
- Edit: Status (Active, Inactive) and Tenant Manager (Yes, No). "Invalid Input" for an inactive or roomless manager.
- Delete = inactive like Mark Inactive ("Delete this account?", "Account Deleted"); Restore ("Account Restored").
  Delete Permanently removes the login and its record in one step ("Delete this account permanently?",
  "Account Deleted Permanently"); an account with a room, bills, payments, concerns or messages is refused.
- Checks: db BE-IT-690 to 694; unit tests/unit/manageAccounts.test.ts; e2e e2e/m29-manage-accounts.spec.ts.

## M30 Backups in Settings (FR-039, NFR-005)
Asked by the human on 2026-11-24: TC-NFR-15 and 16 must be tested in the app only. Scope: lib/backupStore.ts,
api/admin/backups.ts, api/cron/backup.ts, src/lib/backups.ts, src/components/Backups.tsx, SettingsPage, tests.
- Settings > Backups opens one popup: the backups newest first (day, time saved in Manila, size), each with Download
  and Check. "No backups yet. The first one is made at 2 AM." when there are none.
- Download saves santos-bh-<day>.json as it was made. Check: "Backup OK." or "Backup Incomplete.", then a table of
  every backed-up table with its rows in the backup and now (Same, Changed or Missing).
- Backups live in Vercel Blob on the live site and in the folder BACKUP_DIR on this computer (npm run seed writes
  .backups-local), so dev and the tests need no Vercel account. Owner only (api/admin/backups.ts).
- Checks: unit (store in a folder, words), api BE-IT-701, e2e m30-backups (list, check, changed, download, empty,
  tenant refused) on the 3 widths.

## M31 Clear Storage on the Dashboard (FR-040)
Asked by the human on 2026-11-24. Scope: migration 20261124000000_clear_storage.sql, api/admin/storage.ts,
src/lib/clearStorage.ts, src/components/ClearStorage.tsx, AdminDashboard, photo viewers, logs, tests.
- Storage Used card: "Clear Storage" opens a popup with the past months that still have files ("12 GCash proofs,
  5 bill photos, 2.1 MB"). Pick one, Delete Files, "Delete these files?" (Yes, Delete / Cancel), then "Files Deleted"
  with the space freed.
- Only the picture files go; payments, receipts and bills stay. Opening a deleted photo says it was deleted to free
  up storage. One history row "Photo files, <month>". The monthly shrink job skips cleared files.
- Never the current month (Manila) and never the proof of a Pending payment.
- Checks: db BE-IT-695 to 699, api BE-IT-700, unit words, e2e m31-clear-storage on the 3 widths.
