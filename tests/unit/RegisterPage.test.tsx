import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';

const signUp = vi.fn();
const signOut = vi.fn();
const rpc = vi.fn(async () => ({ data: null, error: null }));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { signUp: (...a: unknown[]) => signUp(...a), signOut: () => signOut() }, rpc: (...a: unknown[]) => rpc(...(a as [])) },
  loginEmail: (u: string) => `${u.toLowerCase()}@santosbh.local`,
}));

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
  Email: '', Password: 'password1', 'Confirm Password': 'password1',
};

beforeEach(() => vi.clearAllMocks());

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
    expect(signUp).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByLabelText('Full Name')).toHaveValue('Nina Cruz');
  });

  it('saves the account, signs out, shows "Registration Successful" and OK opens Login', async () => {
    signUp.mockResolvedValueOnce({ error: null });
    renderRegister();
    await fill(GOOD);
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(signUp).toHaveBeenCalledWith({
      email: 'nina.cruz@santosbh.local',
      password: 'password1',
      options: { data: { full_name: 'Nina Cruz', contact_number: '0917 000 1111', email: null } },
    });
    expect(signOut).toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toHaveTextContent('Registration Successful');
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument();
  });

  it('M23: Enter goes box by box (Email included, though optional) and registers on the last one', async () => {
    signUp.mockResolvedValueOnce({ error: null });
    renderRegister();
    await userEvent.click(screen.getByLabelText('Full Name'));
    const steps: [string, string][] = [
      ['Full Name', 'Nina Cruz'], ['Username', 'nina.cruz'], ['Contact #', '0917 000 1111'], ['Email', ''],
      ['Password', 'password1'], ['Confirm Password', 'password1'],
    ];
    for (const [i, [label, value]] of steps.entries()) {
      expect(screen.getByLabelText(label)).toHaveFocus();
      if (value) await userEvent.paste(value);
      await userEvent.keyboard('{Enter}');
      if (i < steps.length - 1) expect(signUp).not.toHaveBeenCalled();
    }
    expect(signUp).toHaveBeenCalledWith({
      email: 'nina.cruz@santosbh.local',
      password: 'password1',
      options: { data: { full_name: 'Nina Cruz', contact_number: '0917 000 1111', email: null } },
    });
    expect(await screen.findByRole('dialog')).toHaveTextContent('Registration Successful');
  });

  it('M23: Enter with every required box filled registers at once, with the same checks as the button', async () => {
    renderRegister();
    await fill({ ...GOOD, 'Confirm Password': 'password2' });
    await userEvent.click(screen.getByLabelText('Contact #'));
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toHaveTextContent('Passwords do not match.');
    expect(signUp).not.toHaveBeenCalled();
  });

  it('M23: Next on every box but Confirm Password, which says Go; all but Email are required', () => {
    renderRegister();
    for (const label of ['Full Name', 'Username', 'Contact #', 'Email', 'Password']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('enterkeyhint', 'next');
    }
    expect(screen.getByLabelText('Confirm Password')).toHaveAttribute('enterkeyhint', 'go');
    for (const label of ['Full Name', 'Username', 'Contact #', 'Password', 'Confirm Password']) expect(screen.getByLabelText(label)).toBeRequired();
    expect(screen.getByLabelText('Email')).not.toBeRequired();
  });

  it('says when the username is taken', async () => {
    signUp.mockResolvedValueOnce({ error: { message: 'User already registered' } });
    renderRegister();
    await fill(GOOD);
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Username has already been taken');
  });

  it('M24: says "Email has already been used" for an email another account has, in any letter case, and does not sign up', async () => {
    rpc.mockResolvedValueOnce({ data: 'maria.reyes', error: null } as never);
    renderRegister();
    await fill({ ...GOOD, Email: 'MARIA.Reyes@gmail.com' });
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Email has already been used');
    expect(rpc).toHaveBeenCalledWith('login_username', { p_identifier: 'MARIA.Reyes@gmail.com' });
    expect(signUp).not.toHaveBeenCalled();
  });

  it('M24: maps the database refusal of a used email (a record with no login) to "Email has already been used"', async () => {
    signUp.mockResolvedValueOnce({ error: { message: 'Database error saving new user' } });
    renderRegister();
    await fill({ ...GOOD, Email: 'fe@gmail.com' });
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Email has already been used');
  });
});
