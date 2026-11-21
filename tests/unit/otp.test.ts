// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CHECK_TEXT, CODE, hashCode, maskEmail, newCode } from '../../lib/otp';
import { codeEmail, smtpSettings } from '../../lib/mail';

// M25 (FR-035): the email code helpers. The database side (10 minutes, 5 tries, 60 seconds) is tested in tests/db.
describe('email codes', () => {
  it('makes 6-digit codes, zero-padded, that vary', () => {
    const codes = Array.from({ length: 200 }, newCode);
    expect(codes.every((c) => CODE.test(c))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(150);
  });

  it('hashes with a secret, by email (any case), purpose and code, and never returns the code itself', () => {
    const h = hashCode('Maria@Gmail.com ', 'register', '123456', 'secret');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain('123456');
    expect(hashCode('maria@gmail.com', 'register', '123456', 'secret')).toBe(h);
    expect(hashCode('maria@gmail.com', 'reset', '123456', 'secret')).not.toBe(h);
    expect(hashCode('maria@gmail.com', 'register', '123457', 'secret')).not.toBe(h);
    expect(hashCode('maria@gmail.com', 'register', '123456', 'other')).not.toBe(h);
    expect(() => hashCode('a@b.c', 'register', '1', '')).toThrow(/OTP_SECRET/);
  });

  it('hides most of the email', () => {
    expect(maskEmail('maria.reyes@gmail.com')).toBe('m***@gmail.com');
    expect(maskEmail('bad')).toBe('***');
  });

  it('has a plain message for every refusal', () => {
    expect(Object.keys(CHECK_TEXT).sort()).toEqual(['expired', 'locked', 'none', 'wrong']);
    expect(CHECK_TEXT.locked).toMatch(/Too many wrong tries/);
  });

  it('writes the code email with the code and the 10 minutes', () => {
    const r = codeEmail('register', '042517');
    expect(r.subject).toMatch(/sign-up code/);
    expect(r.text).toContain('Your code is 042517.');
    expect(r.text).toContain('10 minutes');
    expect(codeEmail('reset', '1').subject).toMatch(/password reset/);
  });

  it('sends through Gmail SMTP when set, the local mail catcher with a local Supabase, and refuses otherwise', () => {
    expect(smtpSettings({ SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASS: 'p' })).toEqual({
      host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: 'u', pass: 'p' },
    });
    expect(smtpSettings({ SUPABASE_URL: 'http://127.0.0.1:55321' })).toMatchObject({ host: '127.0.0.1', port: 55325, secure: false });
    expect(() => smtpSettings({ SUPABASE_URL: 'https://abc.supabase.co' })).toThrow(/not set up/);
  });
});
