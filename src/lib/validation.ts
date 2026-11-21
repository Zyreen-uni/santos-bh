import { MIN_PASSWORD } from '../../lib/accounts';

export { MIN_PASSWORD };

// Register's check lives in lib/accounts.ts: the page and api/account/register (M25) use the same rules.
export { checkRegister, type RegisterInput } from '../../lib/accounts';

// Reset Password (the owner, flowchart page 4): one check, one message.
export function checkNewPassword(password: string, confirm: string): string | null {
  if (!password || !confirm) return 'Type the new password twice.';
  if (password.length < MIN_PASSWORD) return `Password must have at least ${MIN_PASSWORD} characters.`;
  if (password !== confirm) return 'The new passwords do not match.';
  return null;
}

// Change Password (every user, flowchart page 11): the current password, then the new one twice.
export function checkChangePassword(current: string, password: string, confirm: string): string | null {
  if (!current) return 'Type your current password.';
  const problem = checkNewPassword(password, confirm);
  if (problem) return problem;
  if (password === current) return 'The new password must be different from the current one.';
  return null;
}
