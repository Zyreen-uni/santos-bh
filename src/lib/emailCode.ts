import { useCallback, useEffect, useState } from 'react';

// M25, M26: the Register and Forgot Password steps call api/account/register and api/account/forgot. No sign-in is
// needed, so no token is sent. Network trouble comes back as a message, never a throw.
export async function postAccount(url: string, body: unknown): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok && typeof data.error !== 'string') data.error = `Something went wrong (error ${res.status}). Try again.`;
    return { ok: res.ok, status: res.status, body: data };
  } catch {
    return { ok: false, status: 0, body: { error: 'Could not reach the server. Check your connection and try again.' } };
  }
}

// Seconds left before "Resend code" works again. Counted from the clock, not by adding up timer ticks: a busy or
// sleeping phone delays timers, and the server allows the next code after 60 real seconds.
export const secondsLeft = (deadline: number, now: number) => Math.max(0, Math.ceil((deadline - now) / 1000));

export function useCountdown(): [number, (seconds: number) => void] {
  const [deadline, setDeadline] = useState(0);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (deadline <= Date.now()) return;
    const t = setInterval(() => {
      const s = secondsLeft(deadline, Date.now());
      setLeft(s);
      if (s === 0) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [deadline]);
  const start = useCallback((seconds: number) => {
    const end = Date.now() + Math.max(0, seconds) * 1000;
    setDeadline(end);
    setLeft(secondsLeft(end, Date.now()));
  }, []);
  return [left, start];
}
