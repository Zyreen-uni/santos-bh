import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { Check } from 'lucide-react';
import { AuthForm, AuthHeading, SubmitButton } from '@/components/AuthCard';
import { clearLoggedOutNote, hasLoggedOutNote } from '@/components/LogoutConfirm';
import { TextEffect } from '@/components/motion-primitives/text-effect';
import { PasswordField, TextField } from '@/components/ui/Field';
import { MessageDialog } from '@/components/ui/Modal';
import { supabase, loginEmail } from '@/lib/supabase';
import { homeFor, loadAccount, useAuth } from '@/lib/auth';

// Flowchart page 1, left side. Design: C-Login.html (laptop and tablet), C-Phone.html (phone).
// Shown inside the shared Login / Register card (AuthPage).
export default function LoginPage() {
  const { account, loading } = useAuth();
  const navigate = useNavigate();
  // Shown once: the page keeps it for this visit, and a reload or the next visit has no note.
  const [loggedOut] = useState(hasLoggedOutNote);
  useEffect(clearLoggedOutNote, []);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // Wrong credentials use the flowchart's title; other problems get their own.
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError({ title: 'Invalid Username or Password', message: 'Enter your username or email and your password.' });
      return;
    }
    setBusy(true);
    // "Username or Email" (M24): an email is turned into its username first. An unknown email signs in as nobody,
    // so it gets the same "Invalid Username or Password" as a wrong password.
    let name = username.trim();
    if (name.includes('@')) {
      const { data: found, error: lookupError } = await supabase.rpc('login_username', { p_identifier: name });
      if (lookupError) {
        setBusy(false);
        setError({ title: 'Login Failed', message: lookupError.message });
        return;
      }
      if (!found) {
        setBusy(false);
        setError({ title: 'Invalid Username or Password', message: 'Check your username or email and password, then try again.' });
        return;
      }
      name = found as string;
    }
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email: loginEmail(name), password });
    if (authError || !data.session) {
      setBusy(false);
      setError(
        authError?.status === 400 || !authError
          ? { title: 'Invalid Username or Password', message: 'Check your username or email and password, then try again.' }
          : { title: 'Login Failed', message: authError.message },
      );
      return;
    }
    try {
      const acc = await loadAccount(data.session);
      if (acc.status !== 'active') {
        await supabase.auth.signOut();
        setBusy(false);
        setError({ title: 'Account Inactive', message: 'This account is inactive. Ask the owner for help.' });
        return;
      }
      navigate(homeFor(acc), { replace: true });
    } catch (err) {
      await supabase.auth.signOut();
      setBusy(false);
      setError({ title: 'Login Failed', message: err instanceof Error ? err.message : 'Could not open your account. Try again.' });
    }
  }

  // Already signed in: the Login page is not needed (also stops the back button from showing it).
  if (!loading && account && !busy) return <Navigate to={homeFor(account)} replace />;

  return (
    <AuthForm onSubmit={onSubmit}>
      {loggedOut && (
        <div role="status" className="flex items-center gap-2.5 rounded-2xl bg-ok-bg px-4 py-2.5 text-[15px] font-bold text-ok">
          <span aria-hidden className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-ok text-white">
            <Check size={16} strokeWidth={2.6} />
          </span>
          <TextEffect per="word" preset="fade" as="span">
            Logged Out Successfully
          </TextEffect>
        </div>
      )}
      <AuthHeading title="Welcome back" />
      <TextField
        compact
        required
        label="Username or Email"
        autoComplete="username"
        autoCapitalize="none"
        enterKeyHint="next"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <PasswordField
        compact
        required
        label="Password"
        autoComplete="current-password"
        enterKeyHint="go"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Link to="/forgot-password" replace className="-mt-1 self-end text-sm font-semibold text-blue no-underline hover:underline focus-visible:ring-2 focus-visible:ring-blue">
        Forgot password?
      </Link>
      <SubmitButton busy={busy}>Login</SubmitButton>
      <MessageDialog open={!!error} onClose={() => setError(null)} tone="bad" title={error?.title ?? ''} message={error?.message} />
    </AuthForm>
  );
}
