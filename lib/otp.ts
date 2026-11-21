// Email codes (M25 Register, M26 Forgot Password). A 6-digit code is emailed; only its keyed hash is stored, in
// private.email_codes, through the service-role functions otp_issue and otp_check (migration 20261121000000).
// Rules: 10 minutes, 5 tries, the newest code wins, one code per 60 seconds per email and purpose.
import { createHmac, randomInt } from 'node:crypto';

export type CodePurpose = 'register' | 'reset';
export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const RESEND_SECONDS = 60;
export const CODE = /^\d{6}$/;

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

// Keyed, so a copy of the table alone does not give the codes away (there are only a million of them).
export function hashCode(email: string, purpose: CodePurpose, code: string, secret = process.env.OTP_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '') {
  if (!secret) throw new Error('OTP_SECRET or SUPABASE_SERVICE_ROLE_KEY must be set');
  return createHmac('sha256', secret).update(`${email.trim().toLowerCase()}|${purpose}|${code}`).digest('hex');
}

// What otp_check answers, in the words the app shows.
export type CheckResult = 'ok' | 'wrong' | 'expired' | 'locked' | 'none';
export const CHECK_TEXT: Record<Exclude<CheckResult, 'ok'>, string> = {
  wrong: 'Wrong or expired code. Check the email and try again.',
  expired: 'Wrong or expired code. Send a new code.',
  locked: 'Too many wrong tries. Send a new code.',
  none: 'Wrong or expired code. Send a new code.',
};

// "m***@gmail.com": enough for the person to know which inbox to open, not enough to learn someone's email.
export function maskEmail(email: string) {
  const [name, domain] = email.trim().split('@');
  if (!name || !domain) return '***';
  return `${name[0]}***@${domain}`;
}
