import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The theme's own radius tokens (src/index.css), so rounded-card-lg replaces a rounded-lg from a primitive.
const twMerge = extendTailwindMerge({ extend: { theme: { radius: ['card', 'card-lg', 'field'] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Money in pesos with the peso sign and commas: ₱1,830 (centavos only when there are any).
export function peso(amount: number | string) {
  const n = Number(amount);
  return '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
}

// M24: one account per email. The database refuses a used email (tenants_email_unique); say it in plain words.
export const EMAIL_USED = 'Email has already been used';
export function plainError(e: unknown): Error {
  const message = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  return new Error(/tenants_email_unique/.test(message) ? EMAIL_USED : message);
}
