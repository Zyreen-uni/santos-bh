# Decisions (final, from the client and the team)

These win over anything older in the paper or the reference files.

## Property
- 2 buildings. Building 1 has rooms 101 and 102. Building 2 has rooms 201, 202 and 203. 5 rooms total.
- Each room has 4 double-decker beds. Max 8 tenants per room.
- The app opens on Login. There is no landing page.

## Roles
- Owner (admin), Tenant (boarder), Tenant Manager. There is no IT Technician.
- Tenants register their own accounts. The owner can also add a tenant record and create a login for it (api/admin/accounts.js).
- Login uses a username and password. Supabase Auth email is `<username>@santosbh.local`. "Confirm email" is off.
- After login, route by `profiles.role`: admin opens the Admin Dashboard, everyone else opens the Tenant Dashboard. The flowchart shows this as "Is Username = admin?".
- Tenant Manager: the owner assigns any active tenant. One at a time (`tenant_manager` is a single-row table). The role ends when that tenant is marked inactive. The manager keeps every tenant feature.

## Money
- Rent is always per tenant, never per room. One general rent in Settings (`billing_settings.monthly_rent`). Sample: PHP 1,500.
- Changing the rent shows a "Change Monthly Rent?" confirmation popup. The new rent applies from next month's bills. Bills already made keep their rent.
- Due day is 1 to 28 (`billing_settings.due_day`). There is no Rent Mode setting.
- No kWh readings or rates. Each month the tenant manager (or the owner) enters the peso bill of each room meter and of the rest house meter (powers the electric water pump), plus a photo of each bill.
- Electric share = room bill / active tenants in that room, split evenly.
- Water share = rest house bill / all active tenants in both buildings, split evenly.
- Monthly bill = rent + electric share + water share. Bills update at once when the manager saves. No owner approval. The owner can correct the amounts.
- All tenants see every month's utility bill amounts and photos.
- Payment is by GCash proof upload (or cash recorded by the owner). Status: Paid, Unpaid, Pending, Overdue.
- The owner verifies a proof, which marks the bill paid and makes a receipt numbered OR-000001, OR-000002, and so on (database sequence).
- The owner can download one GCash proof, or all proofs of a month as a ZIP with a CSV list. File names look like `2026-10_Room-101_Juan-Dela-Cruz_OR-000001.webp`.

## Records and storage
- Every change is logged in `activity_logs` by database triggers: who, what, when, old and new values. The owner sees all logs. A tenant sees logs about their own records.
- Photos are shrunk in the browser to WebP, max 1280 px (profile photos 512 px). Buckets refuse files over 1 MB.
- Private buckets: `proofs`, `utility-bills`, `avatars`. Show photos with signed URLs.
- A monthly Vercel cron swaps photos older than 12 months for 400 px copies (same path).
- A daily Vercel cron backs up every table to Vercel Blob. Keep 30 days plus the 1st of each month. The daily call also stops the free Supabase project from pausing.
- The owner dashboard shows storage used (`storage_usage()` rpc) and warns at 80%.

## Profile
- Tenants change or remove their own profile photo (`tenants.photo_path`, `avatars` bucket, own folder only).
- Laptop and tablet: camera badge on the avatar, Change Photo and Remove in Edit Profile.
- Phone: a sheet with Take a Photo, Choose from Gallery, Remove Photo.

## Wording
- Use "Deactivate" for rooms and "Mark Inactive" for tenants. Never "Remove" for records.
- Announcements have Draft and Published status.
- Every flowchart decision has only Yes or No answers. Each form has one validation check that loops back to the input.

## Stack
- React + Vite + TypeScript on Vercel.
- Supabase Auth, Postgres with row level security, Supabase Storage.
- Vercel serverless functions: `api/admin/accounts`, `api/cron/backup`, `api/cron/shrink-photos`. The service role key lives only in these functions.
- Vercel Blob for backups.
- Animations from motion-primitives (see docs/design.md).

## Added 2026-10-29
- Every active tenant with a current room gets a bill for every month, even when nobody enters the utility bills.
  The daily cron creates the month's bills from day 1 (Manila time) with rent and the utility shares known so far
  (0 until the utility bills are saved).
- The month's split is a snapshot. The tenants who have a bill with `in_split = true` for that month and room are the
  people the room bill splits between. The water split uses every `in_split` bill of the month. The first bills of the
  month set the snapshot from the active tenants with a current room at that moment.
- A tenant who joins after the month's bills exist gets a bill at once with the full rent and no utility shares
  (`in_split = false`). Full shares start next month.
- A tenant who leaves or is marked inactive mid-month keeps that month's bill as made. A tenant who moves rooms
  mid-month keeps that month's bill on the old room. Both changes take effect next month.
- Saving the utility bills again recomputes the shares of that month's `in_split` bills, using the snapshot count,
  never current occupancy. A bill with any verified payment or a pending payment never changes. If a recompute skips
  a bill for that reason, Utility Billing says so ("Room 101: 1 bill already paid, not changed").
- (M26 added the email code for tenants with an email; M27 removed the owner's reset and M28 brought it back.) The owner resets a tenant's password from the tenant's profile. Logins use `<username>@santosbh.local`, so a reset
  email cannot arrive. The owner gives the new password to the tenant in person.
- A tenant changes their own password in My Profile, after typing the current password.
- To confirm with Mr. Santos (build the default above, note it in docs/NOTES.md): full rent for a tenant who joins
  mid-month, and no utility shares for that first month.

## QA changes, 2026-11-20 (M24 to M27)
- Login accepts the username or the email. The Auth login stays `<username>@santosbh.local`; the email is the
  tenant record's email, or the owner's email set in Settings ("Your Email").
- One account per email (any letter case). A taken username reads "Username has already been taken".
- Codes go by email through Gmail SMTP from the api functions (M25 Register, M26 Forgot Password).
- 2026-11-21 (human, after first keeping the QA list to the Excel): the app changes are wanted too.
- Register: every box is required, email too (the code goes there). A username with capital letters is refused
  ("Username must use small letters only."), not changed quietly.
- Add Tenant picks a tenant who already registered (an account with no room yet) and gives them a room. (M28 later brings back typing a
  new tenant too, see below.) A tenant who forgets the password uses Forgot Password (M26).
- 2026-11-21 (human, M28): nothing is removed from the QA test cases, and every case must pass on the system, so
  Create Login and Reset Password come back on the owner's tenant profile (not the Manage Tenants list). Create Login
  shows only for an active record with no login (an older record; the sample data has Fe Ramos). Reset Password shows
  for an active tenant with a login, for one who has no email for Forgot Password.
- 2026-11-22 (human, M28, QA file "TestCase 1 - revised.xlsx" is the spec): Add Tenant works both ways: the owner
  types a new tenant (Full Name, Contact #, Room, Date Started; no login yet, Create Login on the profile) or picks a
  registered tenant. The app uses the QA wording: "Logout?" with a "Logout" button, "Assign Tenant Manager?", "That
  username is taken. Choose another one.", "The amount is more than the balance of this bill", "JPG, PNG or WebP only",
  "No tenant name has ...", "Save" on Edit Announcement, "Remove Photo". Payments search tenant names and receipt #s,
  rows have Receipt and Download, and "Download all for <month>". Full rooms show "(full)" and are refused. Back shows
  on the tenant profile and on Utility Billing at every width. The Subject of a concern stops at 150 with a message.
- No two active tenants may share a full name, an email or a contact number. An inactive tenant's details may be used
  again.
- 2026-11-23 (human, M29): Settings gets Manage Accounts. Delete makes the account inactive (history kept, can be
  restored); Delete Permanently is offered too, but only for an account with no history. Edit changes Status and
  Tenant Manager only.
- 2026-11-24 (human, M30): QA tests the backups only inside the app (no Vercel dashboard, no npm). Settings gets
  Backups: the daily backups with Download and Check (every table in the file, its rows then and now). No Restore in
  the app (one wrong click would overwrite everything); restoring stays scripts/restore.mjs for the developer.
- 2026-11-24 (human, M31): the owner can free file storage by hand. Dashboard > Storage Used > Clear Storage: pick a
  past month and delete its GCash proof and bill photo files after a confirmation. Payments, receipts and bills stay.
  Never the current month, never the proof of a payment still Pending. Profile photos are not touched.
