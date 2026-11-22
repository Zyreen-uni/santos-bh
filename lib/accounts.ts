// Account helpers. Supabase Auth needs an email, so each username maps to
// "<username>@santosbh.local". Users type only the username and password on the login page:
//   supabase.auth.signInWithPassword({ email: loginEmail(username), password })
export const USERNAME = /^[a-z0-9._]{4,30}$/;
export const MIN_PASSWORD = 8; // the same rule in the Register form, Create Login, Reset and Change Password
export const loginEmail = (username: string) => `${username.toLowerCase()}@santosbh.local`;

export interface RegisterInput {
  fullName: string;
  username: string;
  contactNumber: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The one check of the Register form (flowchart page 1, M25 FR-035). Returns what is wrong, or null.
// Every box is required: the email gets the sign-up code. Capital letters in the username are refused, not changed.
export function checkRegister(f: RegisterInput): string | null {
  if (!f.fullName.trim() || !f.username.trim() || !f.contactNumber.trim() || !f.email.trim() || !f.password || !f.confirmPassword) {
    return 'Please fill in every box: full name, username, contact number, email and password.';
  }
  if (/[A-Z]/.test(f.username)) return 'Username must use small letters only.';
  if (!USERNAME.test(f.username.trim())) {
    return 'Username must be 4 to 30 letters, numbers, dots or underscores, in small letters only.';
  }
  if (!/^[0-9 +()-]{7,20}$/.test(f.contactNumber.trim())) return 'Enter a valid contact number, such as 0917 123 4567.';
  if (!EMAIL.test(f.email.trim())) return 'Enter a valid email, such as maria@gmail.com.';
  if (f.password.length < MIN_PASSWORD) return `Password must have at least ${MIN_PASSWORD} characters.`;
  if (f.password !== f.confirmPassword) return 'Passwords do not match.';
  return null;
}

// A new password typed twice (Forgot Password M26, Change Password): one check, one message.
export function checkNewPassword(password: string, confirm: string): string | null {
  if (!password || !confirm) return 'Type the new password twice.';
  if (password.length < MIN_PASSWORD) return `Password must have at least ${MIN_PASSWORD} characters.`;
  if (password !== confirm) return 'The new passwords do not match.';
  return null;
}
