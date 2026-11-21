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

// Seconds left before "Resend code" works again.
export function useCountdown(): [number, (seconds: number) => void] {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const start = useCallback((seconds: number) => setLeft(Math.max(0, Math.ceil(seconds))), []);
  return [left, start];
}
