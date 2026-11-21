import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';

// M26 (FR-036): Forgot Password sends { step: "send", who } and then { step: "reset", who, code, password,
// confirmPassword } to api/account/forgot. fetch is faked here; the real api is tested in tests/db/api.mjs.
const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);
const reply = (status: number, body: Record<string, unknown>) => Promise.resolve({ ok: status < 300, status, json: async () => body });
const bodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

const { default: ForgotPasswordPage } = await import('@/pages/ForgotPasswordPage');

function renderForgot() {
  return render(
    <MemoryRouter initialEntries={['/forgot-password']}>
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/login" element={<h1>Login page</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

const SENT = 'If the account has an email, we sent a code to m***@gmail.com. It works for 10 minutes.';

async function toCodeStep(who = 'maria.reyes') {
  fetchMock.mockReturnValueOnce(reply(200, { message: SENT }));
  renderForgot();
  await userEvent.type(screen.getByLabelText('Username or Email'), who);
  await userEvent.click(screen.getByRole('button', { name: 'Send Code' }));
  await screen.findByLabelText('Code');
}

async function fillReset(code: string, password: string, confirm = password) {
  await userEvent.type(screen.getByLabelText('Code'), code);
  await userEvent.type(screen.getByLabelText('New Password'), password);
  await userEvent.type(screen.getByLabelText('Confirm New Password'), confirm);
}

beforeEach(() => fetchMock.mockReset());
afterEach(() => vi.useRealTimers());

describe('ForgotPasswordPage', () => {
  it('asks for the username or email first, with Send Code and Back to Login', () => {
    renderForgot();
    expect(screen.getByRole('heading', { name: 'Forgot password' })).toBeInTheDocument();
    expect(screen.getByLabelText('Username or Email')).toBeRequired();
    expect(screen.getByRole('button', { name: 'Send Code' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Login' })).toHaveAttribute('href', '/login');
  });

  it('an empty box is refused without calling the server', async () => {
    renderForgot();
    await userEvent.click(screen.getByRole('button', { name: 'Send Code' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Type your username or email.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Send Code shows the server message, the code and new password boxes, and Resend waits 60 seconds', async () => {
    await toCodeStep();
    expect(bodies()).toEqual([{ step: 'send', who: 'maria.reyes' }]);
    expect(screen.getByText(SENT)).toBeInTheDocument();
    expect(screen.getByLabelText('Username or Email')).toHaveAttribute('readonly');
    for (const label of ['Code', 'New Password', 'Confirm New Password']) expect(screen.getByLabelText(label)).toBeRequired();
    expect(screen.getByRole('button', { name: /Resend code \(60s\)/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset Password' })).toBeInTheDocument();
  });

  it('the right code and a new password: "Password Changed", and OK opens Login', async () => {
    await toCodeStep('Maria.Reyes@Gmail.com');
    fetchMock.mockReturnValueOnce(reply(200, { username: 'maria.reyes' }));
    await fillReset('123456', 'new-pass-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(bodies()[1]).toEqual({ step: 'reset', who: 'Maria.Reyes@Gmail.com', code: '123456', password: 'new-pass-2026', confirmPassword: 'new-pass-2026' });
    expect(await screen.findByRole('dialog')).toHaveTextContent('Password Changed');
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument();
  });

  it('a wrong code shows the server message and the password stays', async () => {
    await toCodeStep();
    fetchMock.mockReturnValueOnce(reply(400, { error: 'Wrong or expired code. Check the email and try again.' }));
    await fillReset('000000', 'new-pass-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Wrong or expired code');
    expect(screen.queryByText('Password Changed')).not.toBeInTheDocument();
  });

  it('passwords that do not match, or are short, or a short code, are refused before the server is called', async () => {
    await toCodeStep();
    await fillReset('123456', 'new-pass-2026', 'new-pass-2027');
    await userEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('The new passwords do not match.');
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    await userEvent.clear(screen.getByLabelText('Code'));
    await userEvent.type(screen.getByLabelText('Code'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Type the 6-digit code from the email.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('an account with no email is told to ask the owner', async () => {
    fetchMock.mockReturnValueOnce(reply(409, { error: 'This account has no email. Ask the owner to add your email, then try again.' }));
    renderForgot();
    await userEvent.type(screen.getByLabelText('Username or Email'), 'luis.cruz');
    await userEvent.click(screen.getByRole('button', { name: 'Send Code' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('This account has no email');
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument();
  });

  it('after 60 seconds Resend code asks for a new code', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await toCodeStep();
    for (let i = 0; i < 61; i++) await act(async () => { vi.advanceTimersByTime(1000); });
    fetchMock.mockReturnValueOnce(reply(200, { message: SENT }));
    await userEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(bodies()[1]).toEqual({ step: 'send', who: 'maria.reyes' });
  });
});
