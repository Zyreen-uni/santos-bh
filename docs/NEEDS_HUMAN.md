# Needs a human: put M24 to M28 on the live app

M24 to M27 (QA, 2026-11-20 and 2026-11-21) are built, tested and reviewed (reports/reviews/M24.md to M27.md say
VERDICT: PASS), and M28 too (reports/reviews/M28.md). Committed locally; nothing was pushed, deployed or
changed in the cloud Supabase. Last full run: 265 unit, 652 database and 375 end-to-end tests, all passed, none skipped.

What changed for users:
- Login takes the username or the email (M24). "Username has already been taken" when a username is used.
- Register needs every box, refuses capital letters in the username, and emails a 6-digit code (M25).
- "Forgot password?" on Login emails a code to reset the password, for the owner and tenants (M26).
- Add Tenant picks a tenant who already registered; Create Login and Reset Password are gone from Manage Tenants;
  no two active tenants may share a full name, email or contact number (M27).

M28 (2026-11-22): the fails in "TestCase 1 - revised with results (deployed app).xlsx". Create Login and Reset
Password are back on the tenant profile, Add Tenant works both ways, and the QA wording and buttons match the file.
The Register code, Forgot Password and email login fails go away once steps 2 to 7 are done.

## Steps (in this order)
1. Before the migrations, check the cloud data for duplicates among active tenants, or step 3 fails. In the Supabase
   SQL editor (cloud project), run:
   ```sql
   select lower(regexp_replace(trim(full_name), '\s+', ' ', 'g')) as name, count(*) from public.tenants
    where status = 'active' group by 1 having count(*) > 1;
   select regexp_replace(contact_number, '\D', '', 'g') as number, count(*) from public.tenants
    where status = 'active' and length(regexp_replace(contact_number, '\D', '', 'g')) >= 7 group by 1 having count(*) > 1;
   select lower(email) as email, count(*) from public.tenants where email is not null group by 1 having count(*) > 1;
   ```
   Each must return no rows. If one does, fix those tenant records first (Edit Tenant, or mark the old one inactive).
2. Push the branch: `git push` (merge on GitHub if you use a pull request).
3. Apply the five new migrations to the cloud project, in order (Supabase CLI `supabase db push`, or paste each file
   in the SQL editor):
   - supabase/migrations/20261120000000_email_login.sql
   - supabase/migrations/20261121000000_email_codes.sql
   - supabase/migrations/20261121000100_reset_target.sql
   - supabase/migrations/20261121000200_registered_tenants.sql
   - supabase/migrations/20261122000000_qa_testcases.sql (M28: Add Tenant can type a new tenant again, QA wording)
4. Supabase dashboard > Authentication > Sign In / Providers: turn OFF "Allow new users to sign up". Register now goes
   through /api/account/register, which checks the email code first; with sign-up on, someone could skip the code.
5. Gmail for the codes: on the Gmail account that will send them, turn on 2-Step Verification, then make an App
   Password (Google Account > Security > App passwords).
6. Vercel > Project > Settings > Environment Variables (Production), add:
   - SMTP_HOST = smtp.gmail.com
   - SMTP_PORT = 465
   - SMTP_USER = that Gmail address
   - SMTP_PASS = the App Password (16 letters)
   - MAIL_FROM = Santos Boarding House <that Gmail address>
   - OTP_SECRET = any long random text
7. Redeploy on Vercel (Deployments, the latest one, Redeploy).
8. Test on the live site: register a test tenant with your own email (the code must arrive), use Forgot password?,
   then mark the test tenant inactive.
9. The owner logs in, opens Settings > Your Email and saves their email, so the owner can use Forgot Password too.
   Tenants who have no email on file: the owner adds it in Edit Tenant, then they can use Forgot Password.

## Also
- Send QA the updated test case file: C:\Users\user\Downloads\TestCase 1 - revised.xlsx (364 cases, 4 per landscape
  long bond page).
- docs/PAPER-CHANGES.md: the paper, ERD and flowcharts do not show M24 to M27 yet (email login, email codes table,
  Forgot Password, Add Tenant from registered accounts).

When this is done, delete this file.
