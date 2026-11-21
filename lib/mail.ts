// Sends the email codes (M25, M26). Production: Gmail SMTP, set in Vercel as SMTP_HOST=smtp.gmail.com,
// SMTP_PORT=465, SMTP_USER, SMTP_PASS (a Gmail App Password) and MAIL_FROM. These live only in the api functions.
// Local: with no SMTP_HOST and a local Supabase, mail goes to the Supabase mail catcher (Mailpit, SMTP port 55325
// in supabase/config.toml), where the tests read it.
import nodemailer, { type Transporter } from 'nodemailer';
import { CODE_MINUTES, type CodePurpose } from './otp.js';

let transport: Transporter | undefined;

export function smtpSettings(env: NodeJS.ProcessEnv = process.env) {
  if (env.SMTP_HOST) {
    const port = Number(env.SMTP_PORT || 465);
    return { host: env.SMTP_HOST, port, secure: port === 465, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined };
  }
  if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.SUPABASE_URL ?? '')) {
    return { host: '127.0.0.1', port: Number(env.SMTP_PORT || 55325), secure: false, auth: undefined };
  }
  throw new Error('Email is not set up yet (SMTP_HOST). Ask the owner.');
}

export function codeEmail(purpose: CodePurpose, code: string) {
  const what = purpose === 'register' ? 'finish creating your tenant account' : 'reset your password';
  const subject = purpose === 'register' ? 'Your Santos Boarding House sign-up code' : 'Your Santos Boarding House password reset code';
  const text = [
    `Your code is ${code}.`,
    '',
    `Type it on the Santos Boarding House page to ${what}. It works for ${CODE_MINUTES} minutes.`,
    'If you did not ask for this, you can ignore this email.',
  ].join('\n');
  return { subject, text };
}

export async function sendCode(to: string, purpose: CodePurpose, code: string) {
  transport ??= nodemailer.createTransport(smtpSettings());
  const { subject, text } = codeEmail(purpose, code);
  await transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER || 'Santos Boarding House <no-reply@santosbh.local>', to, subject, text });
}
