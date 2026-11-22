// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { call, fakeClient, fakeState, type FakeState } from './fakeSupabase';

// M26: api/account/forgot (FR-036). Forgot Password with an email code, for the owner and every tenant.
const state: FakeState = fakeState();
const sent: { to: string; purpose: string; code: string }[] = [];
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient(state) }));
vi.mock('../../lib/mail', () => ({ sendCode: async (to: string, purpose: string, code: string) => void sent.push({ to, purpose, code }) }));
process.env.OTP_SECRET = 'unit-test-secret';
const { default: handler, NO_EMAIL, SENT_UNKNOWN } = await import('../../api/account/forgot');

type Target = { user_id: string; username: string; email: string | null; status: string; tenant_id: number | null };
const MARIA: Target = { user_id: 'maria-uid', username: 'maria.reyes', email: 'maria.reyes@gmail.com', status: 'active', tenant_id: 7 };
let target: Target | null = MARIA;
let check = 'ok';
let wait = 0;
const RESET = { step: 'reset', who: 'maria.reyes', code: '123456', password: 'new-pass-2026', confirmPassword: 'new-pass-2026' };

beforeEach(() => {
  Object.assign(state, fakeState());
  sent.length = 0;
  target = MARIA;
  check = 'ok';
  wait = 0;
  state.rpc = (name) => {
    if (name === 'reset_target') return { data: target ? [target] : [], error: null };
    if (name === 'otp_issue') return { data: wait, error: null };
    if (name === 'otp_check') return { data: check, error: null };
    return { error: null };
  };
});

describe('api/account/forgot', () => {
  it('BE-UT-065 refuses any method but POST, and an empty username or email', async () => {
    expect(await call(handler, { method: 'GET', body: { step: 'send', who: 'maria.reyes' } })).toMatchObject({ status: 405 });
    expect(await call(handler, { body: { step: 'send', who: '  ' } })).toMatchObject({ status: 400 });
    expect(state.calls).toEqual([]);
  });

  it('BE-UT-066 emails a code to the account email for the account, and says where, partly hidden', async () => {
    expect(await call(handler, { body: { step: 'send', who: 'maria.reyes' } })).toEqual({
      status: 200, body: { message: 'If the account has an email, a code was sent to m***@gmail.com. It works for 10 minutes.' },
    });
    expect(sent).toEqual([{ to: 'maria.reyes@gmail.com', purpose: 'reset', code: expect.stringMatching(/^\d{6}$/) }]);
    expect(state.calls.find((c) => c.startsWith('rpc otp_issue'))).toContain('"p_user_id":"maria-uid"');
  });

  it('BE-UT-067 gives the same answer for an unknown or inactive account and sends nothing', async () => {
    target = null;
    expect(await call(handler, { body: { step: 'send', who: 'nobody' } })).toEqual({ status: 200, body: { message: SENT_UNKNOWN } });
    target = { ...MARIA, status: 'inactive' };
    expect(await call(handler, { body: { step: 'send', who: 'maria.reyes' } })).toEqual({ status: 200, body: { message: SENT_UNKNOWN } });
    expect(sent).toEqual([]);
  });

  it('BE-UT-068 tells an active account with no email to ask the owner to reset the password', async () => {
    target = { ...MARIA, email: null };
    expect(await call(handler, { body: { step: 'send', who: 'maria.reyes' } })).toEqual({ status: 409, body: { error: NO_EMAIL } });
    expect(NO_EMAIL).toBe('This account has no email. Ask the owner to reset your password.');
  });

  it('BE-UT-069 answers 429 with the seconds to wait when a code was sent under 60 seconds ago', async () => {
    wait = 30;
    expect(await call(handler, { body: { step: 'send', who: 'maria.reyes' } })).toMatchObject({ status: 429, body: { wait: 30 } });
    expect(sent).toEqual([]);
  });

  it('BE-UT-070 checks the code and the new passwords before changing anything', async () => {
    expect(await call(handler, { body: { ...RESET, code: '12' } })).toMatchObject({ status: 400 });
    expect(await call(handler, { body: { ...RESET, confirmPassword: 'other-pass-2026' } })).toMatchObject({ status: 400, body: { error: 'The new passwords do not match.' } });
    check = 'wrong';
    expect(await call(handler, { body: RESET })).toMatchObject({ status: 400, body: { error: expect.stringMatching(/Wrong or expired code/) } });
    target = null;
    check = 'ok';
    expect(await call(handler, { body: RESET })).toMatchObject({ status: 400 });
    expect(state.calls.some((c) => c.startsWith('updateUserById'))).toBe(false);
  });

  it('BE-UT-071 sets the new password and writes one history row without the password', async () => {
    expect(await call(handler, { body: RESET })).toEqual({ status: 200, body: { username: 'maria.reyes' } });
    expect(state.calls).toContain('updateUserById maria-uid {"password":"new-pass-2026"}');
    const logs = state.calls.filter((c) => c.startsWith('insert activity_logs'));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('"table_name":"auth_password"');
    expect(logs[0]).toContain('"tenant_id":7');
    expect(logs[0]).not.toContain('new-pass-2026');
  });
});
