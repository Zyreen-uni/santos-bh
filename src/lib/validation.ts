import { checkNewPassword, MIN_PASSWORD } from '../../lib/accounts';

export { MIN_PASSWORD };

// Register's check lives in lib/accounts.ts: the page and api/account/register (M25) use the same rules.
export { checkRegister, type RegisterInput } from '../../lib/accounts';

// The new password typed twice: lib/accounts.ts, so api/account/forgot (M26) uses the same rule.
export { checkNewPassword };

// Change Password (every user, flowchart page 11): the current password, then the new one twice.
export function checkChangePassword(current: string, password: string, confirm: string): string | null {
  if (!current) return 'Type your current password.';
  const problem = checkNewPassword(password, confirm);
  if (problem) return problem;
  if (password === current) return 'The new password must be different from the current one.';
  return null;
}
