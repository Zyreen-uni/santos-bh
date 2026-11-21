import { describe, expect, it } from 'vitest';
import { cn, CONTACT_USED, EMAIL_USED, FULL_NAME_USED, peso, plainError } from '@/lib/utils';
import { USERNAME, loginEmail } from '../../lib/accounts';

describe('peso', () => {
  it('shows pesos with the peso sign and commas', () => {
    expect(peso(1830)).toBe('₱1,830');
    expect(peso('8530.00')).toBe('₱8,530');
    expect(peso(30)).toBe('₱30');
  });

  it('keeps centavos when there are any', () => {
    expect(peso(283.33)).toBe('₱283.33');
    expect(peso(1500.5)).toBe('₱1,500.50');
  });
});

describe('cn', () => {
  it('joins classes and lets the last Tailwind class win', () => {
    const hidden = false;
    expect(cn('px-2 text-ink', hidden && 'hidden', 'px-4')).toBe('text-ink px-4');
  });
});

describe('accounts', () => {
  it('maps a username to the login email', () => {
    expect(loginEmail('Maria.Reyes')).toBe('maria.reyes@santosbh.local');
  });

  it('accepts 4 to 30 lowercase letters, numbers, dots or underscores', () => {
    expect(USERNAME.test('maria.reyes')).toBe(true);
    expect(USERNAME.test('ben')).toBe(false);
    expect(USERNAME.test('bad name')).toBe(false);
    expect(USERNAME.test('a'.repeat(31))).toBe(false);
  });
});

describe('cn with the theme radius tokens', () => {
  it('lets a theme radius replace a radius from a primitive', () => {
    expect(cn('rounded-lg p-0', 'rounded-card-lg')).toBe('p-0 rounded-card-lg');
    expect(cn('rounded-lg', 'rounded-r-card-lg', 'rounded-field')).toBe('rounded-field');
  });
});

describe('plainError (M24)', () => {
  it('says "Email has already been used" when the database refuses a used email', () => {
    expect(plainError({ message: 'duplicate key value violates unique constraint "tenants_email_unique"' }).message).toBe(EMAIL_USED);
    expect(EMAIL_USED).toBe('Email has already been used');
  });
  it('M27: says "Full name has already been used" and "Contact number has already been used" for the other unique rules', () => {
    expect(plainError({ message: 'duplicate key value violates unique constraint "tenants_full_name_unique"' }).message).toBe(FULL_NAME_USED);
    expect(plainError({ message: 'duplicate key value violates unique constraint "tenants_contact_unique"' }).message).toBe(CONTACT_USED);
    expect([FULL_NAME_USED, CONTACT_USED]).toEqual(['Full name has already been used', 'Contact number has already been used']);
  });
  it('keeps any other message as it is', () => {
    expect(plainError(new Error('Room is full')).message).toBe('Room is full');
    expect(plainError('plain text').message).toBe('plain text');
  });
});
