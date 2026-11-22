import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';

// M25 (FR-035): Register sends the form to api/account/register in two steps. Step "send" emails a code; step
// "verify" checks it and only then makes the account. fetch is faked here; the real api is tested in tests/db.
const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);
const reply = (status: number, body: Record<string, unknown>) => Promise.resolve({ ok: status < 300, status, json: async () => body });
const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url, body: JSON.parse((init as RequestInit).body as string) }));

const { default: RegisterPage } = await import('@/pages/RegisterPage');

function renderRegister() {
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<h1>Login page</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

// Click each field and paste its value: typing ~50 keys one by one could pass the 5 s test limit when the
// whole suite runs in parallel.
async function fill(values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    if (!value) continue;
    await userEvent.click(screen.getByLabelText(label));
    await userEvent.paste(value);
  }
}

const GOOD = {
  'Full Name': 'Nina Cruz', Username: 'nina.cruz', 'Contact #': '0917 000 1111',
  Email: 'nina.cruz@gmail.com', Password: 'password1', 'Confirm Password': 'password1',
};
const FORM = {
  fullName: 'Nina Cruz', username: 'nina.cruz', contactNumber: '0917 000 1111',
  email: 'nina.cruz@gmail.com', password: 'password1', confirmPassword: 'password1',
};

async function toCodeStep() {
  fetchMock.mockReturnValueOnce(reply(200, { sentTo: 'n***@gmail.com' }));
  renderRegister();
  await fill(GOOD);
  await userEvent.click(screen.getByRole('button', { name: 'Register' }));
  await screen.findByRole('heading', { name: 'Verify your email' });
}

beforeEach(() => fetchMock.mockReset());
afterEach(() => vi.useRealTimers());

describe('RegisterPage', () => {
  it('has the fields of C-Register in order', () => {
    renderRegister();
    const labels = screen.getAllByText(/^(Full Name|Username|Contact #|Email|Password|Confirm Password)$/).map((l) => l.textContent);
    expect(labels).toEqual(['Full Name', 'Username', 'Contact #', 'Email', 'Password', 'Confirm Password']);
  });

  it('shows "Invalid Input" when the passwords do not match, and OK goes back to the form', async () => {
    renderRegister();
    await fill({ ...GOOD, 'Confirm Password': 'password2' });
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Invalid Input');
    expect(dialog).toHaveTextContent('Passwords do not match.');
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByLabelText('Full Name')).toHaveValue('Nina Cruz');
  });

  it('M25: refuses the form when any box is empty, email too, and sends nothing', async () => {
    for (const empty of Object.keys(GOOD)) {
      const view = renderRegister();
      await fill({ ...GOOD, [empty]: '' });
      await userEvent.click(screen.getByRole('button', { name: 'Register' }));
      expect(screen.getByRole('dialog')).toHaveTextContent('Please fill in every box');
      view.unmount();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('M25: refuses a username with capital letters and sends nothing', async () => {
    renderRegister();
    await fill({ ...GOOD, Username: 'Nina.Cruz' });
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Username must use small letters only.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('M25: Register asks for a code and shows "Verify your email" with the hidden email; Resend waits 60 seconds', async () => {
    await toCodeStep();
    expect(calls()).toEqual([{ url: '/api/account/register', body: { step: 'send', ...FORM } }]);
    expect(screen.getByText(/We sent a 6-digit code to n\*\*\*@gmail.com/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend code \(60s\)/ })).toBeDisabled();
    expect(screen.getByLabelText('Code')).toBeRequired();
  });

  it('M25: the right code makes the account, "Registration Successful", and OK opens Login', async () => {
    await toCodeStep();
    fetchMock.mockReturnValueOnce(reply(201, { username: 'nina.cruz' }));
    await userEvent.type(screen.getByLabelText('Code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(calls()[1]).toEqual({ url: '/api/account/register', body: { step: 'verify', ...FORM, code: '123456' } });
    expect(await screen.findByRole('dialog')).toHaveTextContent('Registration Successful');
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument();
  });

  it('M25: a wrong code shows the server message and no account; the code box takes digits only', async () => {
    await toCodeStep();
    fetchMock.mockReturnValueOnce(reply(400, { error: 'Wrong or expired code. Check the email and try again.' }));
    await userEvent.type(screen.getByLabelText('Code'), '12ab3456');
    expect(screen.getByLabelText('Code')).toHaveValue('123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Wrong or expired code');
    expect(screen.queryByText('Registration Successful')).not.toBeInTheDocument();
  });

  it('M25: Verify with fewer than 6 digits asks for the code and calls nothing', async () => {
    await toCodeStep();
    await userEvent.type(screen.getByLabelText('Code'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Type the 6-digit code from the email.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('M25: Back shows the Register form again with the boxes still filled', async () => {
    await toCodeStep();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toHaveValue('nina.cruz');
    expect(screen.getByLabelText('Email')).toHaveValue('nina.cruz@gmail.com');
  });

  it('M25: after 60 seconds Resend code sends a new code', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await toCodeStep();
    // The countdown sets one 1-second timer per tick after each render, so move the clock a second at a time.
    for (let i = 0; i < 61; i++) await act(async () => { vi.advanceTimersByTime(1000); });
    fetchMock.mockReturnValueOnce(reply(200, { sentTo: 'n***@gmail.com' }));
    const resend = screen.getByRole('button', { name: 'Resend code' });
    expect(resend).toBeEnabled();
    await userEvent.click(resend);
    expect(calls()[1].body.step).toBe('send');
    expect(await screen.findByRole('button', { name: /Resend code \(\d+s\)/ })).toBeDisabled();
  });

  it('M23: Enter goes box by box and asks for the code on the last one', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { sentTo: 'n***@gmail.com' }));
    renderRegister();
    await userEvent.click(screen.getByLabelText('Full Name'));
    const steps = Object.entries(GOOD);
    for (const [i, [label, value]] of steps.entries()) {
      expect(screen.getByLabelText(label)).toHaveFocus();
      await userEvent.paste(value);
      await userEvent.keyboard('{Enter}');
      if (i < steps.length - 1) expect(fetchMock).not.toHaveBeenCalled();
    }
    expect(calls()[0].body).toEqual({ step: 'send', ...FORM });
    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
  });

  it('M23: Enter with every required box filled registers at once, with the same checks as the button', async () => {
    renderRegister();
    await fill({ ...GOOD, 'Confirm Password': 'password2' });
    await userEvent.click(screen.getByLabelText('Contact #'));
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toHaveTextContent('Passwords do not match.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('M23, M25: Next on every box but Confirm Password, which says Go; every box is required', () => {
    renderRegister();
    for (const label of ['Full Name', 'Username', 'Contact #', 'Email', 'Password']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('enterkeyhint', 'next');
    }
    expect(screen.getByLabelText('Confirm Password')).toHaveAttribute('enterkeyhint', 'go');
    for (const label of Object.keys(GOOD)) expect(screen.getByLabelText(label)).toBeRequired();
  });

  it('says "That username is taken. Choose another one." when the server refuses the username', async () => {
    fetchMock.mockReturnValueOnce(reply(409, { error: 'That username is taken. Choose another one.' }));
    renderRegister();
    await fill(GOOD);
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('That username is taken. Choose another one.');
    expect(screen.queryByRole('heading', { name: 'Verify your email' })).not.toBeInTheDocument();
  });

  it('M24: says "Email has already been used" when the server refuses the email', async () => {
    fetchMock.mockReturnValueOnce(reply(409, { error: 'Email has already been used' }));
    renderRegister();
    await fill({ ...GOOD, Email: 'MARIA.Reyes@gmail.com' });
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Email has already been used');
  });

  it('M25: a lost connection gives a plain message, not a crash', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderRegister();
    await fill(GOOD);
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Could not reach the server');
  });
});
