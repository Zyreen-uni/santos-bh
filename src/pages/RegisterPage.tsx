import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AuthForm, AuthHeading, SubmitButton } from '@/components/AuthCard';
import { PasswordField, TextField } from '@/components/ui/Field';
import { MessageDialog } from '@/components/ui/Modal';
import { postAccount, useCountdown } from '@/lib/emailCode';
import { checkRegister, type RegisterInput } from '@/lib/validation';
import { cn } from '@/lib/utils';

const EMPTY: RegisterInput = { fullName: '', username: '', contactNumber: '', email: '', password: '', confirmPassword: '' };

// Flowchart page 1, right side. Design: C-Register.html (laptop and tablet), C-Phone.html (phone).
// Shown inside the shared Login / Register card (AuthPage). Three rows of two fields on a laptop and a tablet, so the
// card fits the screen without scrolling; on a phone the name and the email take a full row.
// M25 (FR-035): Register emails a 6-digit code first; "Verify your email" checks it and only then is the account made
// (api/account/register). Every new account is a tenant: the database trigger sets the role.
export default function RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCountdown();

  const set = (key: keyof RegisterInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function send() {
    setBusy(true);
    const r = await postAccount('/api/account/register', { step: 'send', ...form });
    setBusy(false);
    if (r.ok) {
      setSentTo(String(r.body.sentTo));
      setCode('');
      startWait(60);
    } else {
      if (typeof r.body.wait === 'number') startWait(r.body.wait);
      setError(String(r.body.error));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sentTo) {
      const problem = checkRegister(form);
      if (problem) setError(problem);
      else await send();
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Type the 6-digit code from the email.');
      return;
    }
    setBusy(true);
    const r = await postAccount('/api/account/register', { step: 'verify', ...form, code: code.trim() });
    setBusy(false);
    if (r.ok) setDone(true);
    else setError(String(r.body.error));
  }

  const dialogs = (
    <>
      <MessageDialog open={!!error} onClose={() => setError('')} tone="bad" title="Invalid Input" message={error} />
      <MessageDialog
        open={done}
        onClose={() => navigate('/login', { replace: true })}
        tone="ok"
        title="Registration Successful"
        message="You can now log in with your username and password."
      />
    </>
  );

  if (sentTo) {
    return (
      <AuthForm onSubmit={onSubmit}>
        <AuthHeading title="Verify your email" subtitle={`We sent a 6-digit code to ${sentTo}. It works for 10 minutes.`} />
        <TextField
          compact
          required
          label="Code"
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          enterKeyHint="go"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
        <div className="-mt-1 flex items-center justify-between">
          <button type="button" onClick={() => setSentTo('')} className="cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-blue hover:underline">
            Back
          </button>
          <button
            type="button"
            disabled={wait > 0 || busy}
            onClick={send}
            className={cn('cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-blue hover:underline', 'disabled:cursor-default disabled:text-muted disabled:no-underline')}
          >
            {wait > 0 ? `Resend code (${wait}s)` : 'Resend code'}
          </button>
        </div>
        <SubmitButton busy={busy}>Verify</SubmitButton>
        {dialogs}
      </AuthForm>
    );
  }

  return (
    <AuthForm onSubmit={onSubmit}>
      <AuthHeading title="Create your tenant account" subtitle="The owner assigns your room after you register." />
      <div className="grid grid-cols-2 gap-x-3 gap-y-3 short:gap-y-2">
        <TextField compact required label="Full Name" className="max-md:col-span-2" autoComplete="name" enterKeyHint="next" value={form.fullName} onChange={set('fullName')} />
        <TextField compact required label="Username" autoComplete="username" autoCapitalize="none" enterKeyHint="next" value={form.username} onChange={set('username')} />
        <TextField compact required label="Contact #" type="tel" autoComplete="tel" enterKeyHint="next" value={form.contactNumber} onChange={set('contactNumber')} />
        <TextField compact required label="Email" className="max-md:col-span-2" type="email" autoComplete="email" enterKeyHint="next" value={form.email} onChange={set('email')} />
        <PasswordField compact required label="Password" autoComplete="new-password" enterKeyHint="next" value={form.password} onChange={set('password')} />
        <PasswordField compact required label="Confirm Password" autoComplete="new-password" enterKeyHint="go" value={form.confirmPassword} onChange={set('confirmPassword')} />
      </div>
      <SubmitButton busy={busy}>Register</SubmitButton>
      {dialogs}
    </AuthForm>
  );
}
