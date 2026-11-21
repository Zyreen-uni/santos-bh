import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { AuthForm, AuthHeading, SubmitButton } from '@/components/AuthCard';
import { PasswordField, TextField } from '@/components/ui/Field';
import { MessageDialog } from '@/components/ui/Modal';
import { postAccount, useCountdown } from '@/lib/emailCode';
import { checkNewPassword } from '@/lib/validation';

// M26 Forgot Password (FR-036), in the same card as Login and Register. Step 1: username or email, Send Code.
// Step 2: the code from the email and the new password twice. The server (api/account/forgot) checks the code.
export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [who, setWho] = useState('');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCountdown();

  async function send() {
    if (!who.trim()) {
      setError('Type your username or email.');
      return;
    }
    setBusy(true);
    const r = await postAccount('/api/account/forgot', { step: 'send', who: who.trim() });
    setBusy(false);
    if (r.ok) {
      setSent(String(r.body.message));
      setCode('');
      startWait(60);
    } else {
      if (typeof r.body.wait === 'number') startWait(r.body.wait);
      setError(String(r.body.error));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sent) return send();
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Type the 6-digit code from the email.');
      return;
    }
    const problem = checkNewPassword(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    const r = await postAccount('/api/account/forgot', { step: 'reset', who: who.trim(), code: code.trim(), password, confirmPassword: confirm });
    setBusy(false);
    if (r.ok) setDone(true);
    else setError(String(r.body.error));
  }

  return (
    <AuthForm onSubmit={onSubmit}>
      <AuthHeading title="Forgot password" subtitle={sent ? sent : 'We will email a 6-digit code to the email on your account.'} />
      <TextField
        compact
        required
        label="Username or Email"
        autoComplete="username"
        autoCapitalize="none"
        enterKeyHint={sent ? 'next' : 'go'}
        readOnly={!!sent}
        value={who}
        onChange={(e) => setWho(e.target.value)}
      />
      {sent && (
        <>
          <TextField
            compact
            required
            label="Code"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            enterKeyHint="next"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <PasswordField compact required label="New Password" autoComplete="new-password" enterKeyHint="next" value={password} onChange={(e) => setPassword(e.target.value)} />
          <PasswordField compact required label="Confirm New Password" autoComplete="new-password" enterKeyHint="go" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <button
            type="button"
            disabled={wait > 0 || busy}
            onClick={send}
            className="-mt-1 cursor-pointer self-end border-0 bg-transparent p-0 text-sm font-semibold text-blue hover:underline disabled:cursor-default disabled:text-muted disabled:no-underline"
          >
            {wait > 0 ? `Resend code (${wait}s)` : 'Resend code'}
          </button>
        </>
      )}
      <SubmitButton busy={busy}>{sent ? 'Reset Password' : 'Send Code'}</SubmitButton>
      <Link to="/login" replace className="self-center text-sm font-semibold text-blue no-underline hover:underline">
        Back to Login
      </Link>
      <MessageDialog open={!!error} onClose={() => setError('')} tone="bad" title="Invalid Input" message={error} />
      <MessageDialog
        open={done}
        onClose={() => navigate('/login', { replace: true })}
        tone="ok"
        title="Password Changed"
        message="You can now log in with your new password."
      />
    </AuthForm>
  );
}
