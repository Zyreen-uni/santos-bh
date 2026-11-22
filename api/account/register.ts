// POST /api/account/register (M25, FR-035). A visitor creates a tenant account in two steps:
//   { step: "send", fullName, username, contactNumber, email, password, confirmPassword }
//     checks the form, refuses a taken username or email, then emails a 6-digit code.  200 { sentTo }
//   { step: "verify", ...the same form, code }
//     checks the code, then creates the login with the service role. The database trigger makes the profile and the
//     tenant record from the sign-up data, as before. 201 { username }
// Public sign-up in Supabase Auth is off, so this is the only way in.
import { admin } from '../../lib/supabaseAdmin.js';
import { checkRegister, loginEmail, type RegisterInput } from '../../lib/accounts.js';
import { CHECK_TEXT, CODE, hashCode, maskEmail, newCode, type CheckResult } from '../../lib/otp.js';
import { sendCode } from '../../lib/mail.js';
import { HttpError, type ApiRequest, type ApiResponse } from '../../lib/http.js';

export const USERNAME_TAKEN = 'That username is taken. Choose another one.';
export const EMAIL_USED = 'Email has already been used';
// M27: no two active tenants share a full name, an email or a contact number.
export const TAKEN_TEXT: Record<string, string> = {
  username: USERNAME_TAKEN, email: EMAIL_USED,
  full_name: 'Full name has already been used', contact: 'Contact number has already been used',
};

type Body = Partial<RegisterInput> & { step?: string; code?: string };

function readForm(body: Body): RegisterInput {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    fullName: s(body.fullName), username: s(body.username), contactNumber: s(body.contactNumber),
    email: s(body.email), password: s(body.password), confirmPassword: s(body.confirmPassword),
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
    const body = (req.body || {}) as Body;
    const form = readForm(body);
    const problem = checkRegister(form);
    if (problem) return res.status(400).json({ error: problem });
    const username = form.username.trim().toLowerCase();
    const email = form.email.trim().toLowerCase();

    const whatIsTaken = async () => {
      const { data, error } = await admin().rpc('register_taken', {
        p_username: username, p_email: email, p_full_name: form.fullName.trim(), p_contact: form.contactNumber.trim(),
      });
      if (error) throw new HttpError(500, error.message);
      return typeof data === 'string' ? TAKEN_TEXT[data] : undefined;
    };
    const taken = await whatIsTaken();
    if (taken) return res.status(409).json({ error: taken });

    if (body.step === 'send') {
      const code = newCode();
      const { data: wait, error } = await admin().rpc('otp_issue', { p_email: email, p_purpose: 'register', p_hash: hashCode(email, 'register', code) });
      if (error) throw new HttpError(500, error.message);
      if (wait > 0) return res.status(429).json({ error: `Wait ${wait} seconds before asking for a new code.`, wait });
      try {
        await sendCode(email, 'register', code);
      } catch {
        // The code is saved but did not go out; the 60-second wait still applies to the next try.
        return res.status(502).json({ error: 'We could not send the email. Check the address, then try again in a minute.', wait: 60 });
      }
      return res.status(200).json({ sentTo: maskEmail(email) });
    }

    if (body.step === 'verify') {
      const code = String(body.code ?? '').trim();
      if (!CODE.test(code)) return res.status(400).json({ error: 'Type the 6-digit code from the email.' });
      const { data: result, error } = await admin().rpc('otp_check', { p_email: email, p_purpose: 'register', p_hash: hashCode(email, 'register', code) });
      if (error) throw new HttpError(500, error.message);
      if (result !== 'ok') return res.status(400).json({ error: CHECK_TEXT[result as Exclude<CheckResult, 'ok'>] ?? CHECK_TEXT.wrong });
      const { error: createError } = await admin().auth.admin.createUser({
        email: loginEmail(username), password: form.password, email_confirm: true,
        user_metadata: { full_name: form.fullName.trim(), contact_number: form.contactNumber.trim(), email },
      });
      if (createError) {
        // Taken between the two steps: Auth says 422 for the username; the sign-up trigger's unique indexes only
        // give "Database error saving new user", so ask again what is taken.
        if (createError.status === 422) return res.status(409).json({ error: USERNAME_TAKEN });
        const nowTaken = await whatIsTaken();
        if (nowTaken) return res.status(409).json({ error: nowTaken });
        throw new HttpError(500, createError.message);
      }
      return res.status(201).json({ username });
    }

    return res.status(400).json({ error: 'step must be "send" or "verify"' });
  } catch (e) {
    res.status(e instanceof HttpError ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
