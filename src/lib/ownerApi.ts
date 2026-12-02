import { supabase } from '@/lib/supabase';

// POST to one of the owner's api/admin functions with the signed-in user's token. Throws the server's message.
export async function ownerApi<T>(path: string, body: unknown, failText: string): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  });
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(out.error || `${failText} (error ${res.status}).`);
  return out;
}

export function saveTextFile(text: string, fileName: string, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}
