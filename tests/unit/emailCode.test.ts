import { describe, expect, it } from 'vitest';
import { secondsLeft } from '@/lib/emailCode';

// M25, M26: the Resend code wait follows the clock, so late timer ticks on a busy phone do not stretch the 60 seconds.
describe('Resend code countdown', () => {
  it('counts the whole seconds left to the deadline, rounding up, and never below 0', () => {
    const start = 1_000_000;
    const deadline = start + 60_000;
    expect(secondsLeft(deadline, start)).toBe(60);
    expect(secondsLeft(deadline, start + 250)).toBe(60);
    expect(secondsLeft(deadline, start + 1_000)).toBe(59);
    expect(secondsLeft(deadline, start + 59_001)).toBe(1);
    expect(secondsLeft(deadline, start + 60_000)).toBe(0);
    expect(secondsLeft(deadline, start + 90_000)).toBe(0);
  });

  it('is right after a long gap between ticks (a slow or sleeping device)', () => {
    const start = 5_000;
    // Only two ticks arrive, 45 s apart: the second still shows the true time left.
    expect(secondsLeft(start + 60_000, start + 45_000)).toBe(15);
  });
});
