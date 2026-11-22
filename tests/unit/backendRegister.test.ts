// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { call, fakeClient, fakeState, type FakeState } from './fakeSupabase';

// M25, M27: api/account/register (FR-035, FR-037). Send emails a code; Verify checks it and makes the account.
const state: FakeState = fakeState();
const sent: { to: string; purpose: string; code: string }[] = [];
let mailFails = false;
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient(state) }));
vi.mock('../../lib/mail', () => ({
  sendCode: async (to: string, purpose: string, code: string) => {
    if (mailFails) throw new Error('SMTP down');
    sent.push({ to, purpose, code });
  },
}));
process.env.OTP_SECRET = 'unit-test-secret';
const { default: handler } = await import('../../api/account/register');

const FORM = {
  fullName: 'Nina Cruz', username: 'nina.cruz', contactNumber: '0917 000 1111',
  email: 'Nina.Cruz@Gmail.com', password: 'welcome-2026', confirmPassword: 'welcome-2026',
};
let taken: string | null = null;
let wait = 0;
let check = 'ok';

beforeEach(() => {
  Object.assign(state, fakeState());
  sent.length = 0;
  mailFails = false;
  taken = null;
  wait = 0;
  check = 'ok';
  state.rpc = (name) => {
    if (name === 'register_taken') return { data: taken, error: null };
    if (name === 'otp_issue') return { data: wait, error: null };
    if (name === 'otp_check') return { data: check, error: null };
    return { error: null };
  };
});

describe('api/account/register', () => {
  it('BE-UT-056 refuses any method but POST, and an unknown step', async () => {
    expect(await call(handler, { method: 'GET', body: { step: 'send', ...FORM } })).toMatchObject({ status: 405 });
    expect(await call(handler, { body: { step: 'other', ...FORM } })).toMatchObject({ status: 400, body: { error: 'step must be "send" or "verify"' } });
  });

  it('BE-UT-057 checks the form first: every box, small letters, then nothing is looked up or sent', async () => {
    expect(await call(handler, { body: { step: 'send', ...FORM, email: '' } })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/Please fill in every box/) } });
    expect(await call(handler, { body: { step: 'send', ...FORM, username: 'Nina.Cruz' } })).toMatchObject({ status: 400, body: { error: 'Username must use small letters only.' } });
    expect(state.calls).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('BE-UT-058 refuses a taken username, email, full name or contact number with its own message', async () => {
    const answers: Record<string, string> = {
      username: 'That username is taken. Choose another one.', email: 'Email has already been used',
      full_name: 'Full name has already been used', contact: 'Contact number has already been used',
    };
    for (const [what, message] of Object.entries(answers)) {
      taken = what;
      expect(await call(handler, { body: { step: 'send', ...FORM } })).toEqual({ status: 409, body: { error: message } });
    }
    expect(sent).toEqual([]);
  });

  it('BE-UT-059 sends a 6-digit code to the email in small letters and says where, partly hidden', async () => {
    expect(await call(handler, { body: { step: 'send', ...FORM } })).toEqual({ status: 200, body: { sentTo: 'n***@gmail.com' } });
    expect(sent).toEqual([{ to: 'nina.cruz@gmail.com', purpose: 'register', code: expect.stringMatching(/^\d{6}$/) }]);
    const issue = state.calls.find((c) => c.startsWith('rpc otp_issue'))!;
    expect(issue).toContain('"p_email":"nina.cruz@gmail.com"');
    expect(issue).not.toContain(sent[0].code);
  });

  it('BE-UT-060 answers 429 with the seconds to wait, and sends nothing', async () => {
    wait = 42;
    expect(await call(handler, { body: { step: 'send', ...FORM } })).toEqual({ status: 429, body: { error: 'Wait 42 seconds before asking for a new code.', wait: 42 } });
    expect(sent).toEqual([]);
  });

  it('BE-UT-061 a failed email gives a plain message, never the mail server error', async () => {
    mailFails = true;
    const r = await call(handler, { body: { step: 'send', ...FORM } });
    expect(r).toEqual({ status: 502, body: { error: 'We could not send the email. Check the address, then try again in a minute.', wait: 60 } });
  });

  it('BE-UT-062 Verify needs a 6-digit code and refuses a wrong, expired or locked one without making an account', async () => {
    expect(await call(handler, { body: { step: 'verify', ...FORM, code: '12' } })).toMatchObject({ status: 400, body: { error: 'Type the 6-digit code from the email.' } });
    for (const [result, text] of [['wrong', /Wrong or expired code/], ['expired', /Send a new code/], ['locked', /Too many wrong tries/], ['none', /Send a new code/]] as const) {
      check = result;
      expect(await call(handler, { body: { step: 'verify', ...FORM, code: '123456' } })).toMatchObject({ status: 400, body: { error: expect.stringMatching(text) } });
    }
    expect(state.calls.some((c) => c.startsWith('createUser'))).toBe(false);
  });

  it('BE-UT-063 the right code makes the login as <username>@santosbh.local with the details for the sign-up trigger', async () => {
    expect(await call(handler, { body: { step: 'verify', ...FORM, code: '123456' } })).toEqual({ status: 201, body: { username: 'nina.cruz' } });
    const create = state.calls.find((c) => c.startsWith('createUser'))!;
    expect(JSON.parse(create.slice('createUser '.length))).toEqual({
      email: 'nina.cruz@santosbh.local', password: 'welcome-2026', email_confirm: true,
      user_metadata: { full_name: 'Nina Cruz', contact_number: '0917 000 1111', email: 'nina.cruz@gmail.com' },
    });
  });

  it('BE-UT-064 a username or detail taken between the steps is refused at Verify with its message; anything else is a 500', async () => {
    state.createUser = () => ({ data: null, error: { message: 'A user with this email address has already been registered', status: 422 } });
    expect(await call(handler, { body: { step: 'verify', ...FORM, code: '123456' } })).toEqual({ status: 409, body: { error: 'That username is taken. Choose another one.' } });
    // The sign-up trigger's unique indexes only give "Database error saving new user": the handler asks again.
    state.createUser = () => {
      taken = 'contact';
      return { data: null, error: { message: 'Database error saving new user', status: 500 } };
    };
    taken = null;
    expect(await call(handler, { body: { step: 'verify', ...FORM, code: '123456' } })).toEqual({ status: 409, body: { error: 'Contact number has already been used' } });
    state.createUser = () => ({ data: null, error: { message: 'Database error saving new user', status: 500 } });
    taken = null;
    expect(await call(handler, { body: { step: 'verify', ...FORM, code: '123456' } })).toEqual({ status: 500, body: { error: 'Database error saving new user' } });
  });
});
