// POST /api/account/forgot (M26, FR-036). Forgot Password with an email code, for the owner and every tenant:
//   { step: "send", who }            who = username or email. Emails a 6-digit code to the account's email.
//                                    200 { message } is the same whether or not the account exists, so this cannot be
//                                    used to find accounts. An active account with no email is told to ask the owner.
//   { step: "reset", who, code, password, confirmPassword }
//                                    checks the code, sets the new password, writes one history log row (never the
//                                    password). 200 { username }
import { admin } from '../../lib/supabaseAdmin.js';
import { checkNewPassword } from '../../lib/accounts.js';
import { CHECK_TEXT, CODE, hashCode, maskEmail, newCode, type CheckResult } from '../../lib/otp.js';
import { sendCode } from '../../lib/mail.js';
import { HttpError, type ApiRequest, type ApiResponse } from '../../lib/http.js';

// The owner cannot reset passwords (M27); they add the email in Edit Tenant, then the tenant tries again.
export const NO_EMAIL = 'This account has no email. Ask the owner to add your email, then try again.';
export const sentText = (to: string) => `If the account has an email, we sent a code to ${to}. It works for 10 minutes.`;
export const SENT_UNKNOWN = 'If the account has an email, we sent a code to it. It works for 10 minutes.';

interface Body { step?: string; who?: string; code?: string; password?: string; confirmPassword?: string }
interface Target { user_id: string; username: string; email: string | null; status: string; tenant_id: number | null }

async function findAccount(who: string): Promise<Target | null> {
  const { data, error } = await admin().rpc('reset_target', { p_identifier: who });
  if (error) throw new HttpError(500, error.message);
  return (data as Target[] | null)?.[0] ?? null;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
    const body = (req.body || {}) as Body;
    const who = String(body.who ?? '').trim();
    if (!who) return res.status(400).json({ error: 'Type your username or email.' });
    const account = await findAccount(who);
    const usable = account && account.status === 'active' && account.email ? account : null;

    if (body.step === 'send') {
      if (account && account.status === 'active' && !account.email) return res.status(409).json({ error: NO_EMAIL });
      if (!usable) return res.status(200).json({ message: SENT_UNKNOWN });
      const code = newCode();
      const { data: wait, error } = await admin().rpc('otp_issue', {
        p_email: usable.email, p_purpose: 'reset', p_hash: hashCode(usable.email!, 'reset', code), p_user_id: usable.user_id,
      });
      if (error) throw new HttpError(500, error.message);
      if (wait > 0) return res.status(429).json({ error: `Wait ${wait} seconds before asking for a new code.`, wait });
      await sendCode(usable.email!, 'reset', code);
      return res.status(200).json({ message: sentText(maskEmail(usable.email!)) });
    }

    if (body.step === 'reset') {
      const code = String(body.code ?? '').trim();
      if (!CODE.test(code)) return res.status(400).json({ error: 'Type the 6-digit code from the email.' });
      const problem = checkNewPassword(String(body.password ?? ''), String(body.confirmPassword ?? ''));
      if (problem) return res.status(400).json({ error: problem });
      if (!usable) return res.status(400).json({ error: CHECK_TEXT.wrong });
      const { data: result, error } = await admin().rpc('otp_check', {
        p_email: usable.email, p_purpose: 'reset', p_hash: hashCode(usable.email!, 'reset', code), p_user_id: usable.user_id,
      });
      if (error) throw new HttpError(500, error.message);
      if (result !== 'ok') return res.status(400).json({ error: CHECK_TEXT[result as Exclude<CheckResult, 'ok'>] ?? CHECK_TEXT.wrong });

      const { error: e2 } = await admin().auth.admin.updateUserById(usable.user_id, { password: String(body.password) });
      if (e2) throw new HttpError(500, e2.message);
      // One history row: whose password was reset and how. Never the password itself (FR-025).
      const { error: logError } = await admin().from('activity_logs').insert({
        actor_id: usable.user_id, actor_name: usable.username, action: 'update', table_name: 'auth_password',
        record_id: String(usable.tenant_id ?? usable.username), tenant_id: usable.tenant_id, old_data: null,
        new_data: { password: 'reset by email code' },
      });
      if (logError) throw new HttpError(500, `The password is changed, but the history log failed: ${logError.message}`);
      return res.status(200).json({ username: usable.username });
    }

    return res.status(400).json({ error: 'step must be "send" or "reset"' });
  } catch (e) {
    res.status(e instanceof HttpError ? e.status : 500).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
