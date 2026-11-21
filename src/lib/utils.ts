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
// M27: no two active tenants share a full name or a contact number either.
export const FULL_NAME_USED = 'Full name has already been used';
export const CONTACT_USED = 'Contact number has already been used';
const UNIQUE_TEXT: [RegExp, string][] = [
  [/tenants_email_unique/, EMAIL_USED], [/tenants_full_name_unique/, FULL_NAME_USED], [/tenants_contact_unique/, CONTACT_USED],
];
export function plainError(e: unknown): Error {
  const message = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  return new Error(UNIQUE_TEXT.find(([re]) => re.test(message))?.[1] ?? message);
}
