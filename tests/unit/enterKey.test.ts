import { describe, expect, it } from 'vitest';
import { enterTarget } from '@/lib/enterKey';

// M23: Enter on Login and Register. Boxes in screen order; required ones hold the form back until filled.
const box = (value: string, required = true) => ({ value, required });

describe('enterTarget', () => {
  it('moves to the next empty box after this one', () => {
    expect(enterTarget([box('owner'), box('')], 0)).toBe(1);
    expect(enterTarget([box('Ana'), box(''), box(''), box('', false), box(''), box('')], 0)).toBe(1);
  });

  it('moves on from an empty box too', () => {
    expect(enterTarget([box(''), box('')], 0)).toBe(1);
  });

  it('skips boxes that are already filled', () => {
    expect(enterTarget([box('Ana'), box('ana.lim'), box(''), box('', false), box('pw-123456'), box('')], 0)).toBe(2);
  });

  it('visits the optional Email box when it is next and something required is still empty', () => {
    expect(enterTarget([box('Ana'), box('ana.lim'), box('0917'), box('', false), box(''), box('')], 2)).toBe(3);
    expect(enterTarget([box('Ana'), box('ana.lim'), box('0917'), box('', false), box(''), box('')], 3)).toBe(4);
  });

  it('goes back to the first empty required box when none is left after this one', () => {
    expect(enterTarget([box(''), box('pw')], 1)).toBe(0);
    expect(enterTarget([box('Ana'), box(''), box('0917'), box('', false), box('pw-123456'), box('pw-123456')], 5)).toBe(1);
  });

  it('sends the form when every required box is filled, even with Email empty', () => {
    expect(enterTarget([box('owner'), box('secret')], 1)).toBe('submit');
    expect(enterTarget([box('owner'), box('secret')], 0)).toBe('submit');
    expect(enterTarget([box('Ana'), box('ana.lim'), box('0917'), box('', false), box('pw-123456'), box('pw-123456')], 2)).toBe('submit');
  });

  it('counts a box with only spaces as empty', () => {
    expect(enterTarget([box('   '), box('secret')], 1)).toBe(0);
  });
});
