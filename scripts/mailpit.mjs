// M25, M26: reads the email codes the api functions send to the local mail catcher (Mailpit, from
// `npx supabase status`). Local tests only; production mail goes through Gmail SMTP.

// The newest code sent to an address, or '' when none came within the wait.
export async function latestCode(mailUrl, to, { waitMs = 10_000 } = {}) {
  const until = Date.now() + waitMs;
  for (;;) {
    const list = await (await fetch(`${mailUrl}/api/v1/search?limit=1&query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${mailUrl}/api/v1/message/${id}`)).json();
      const m = /Your code is (\d{6})\./.exec(msg.Text ?? '');
      if (m) return m[1];
    }
    if (Date.now() > until) return '';
    await new Promise((r) => setTimeout(r, 250));
  }
}

// How many emails an address has.
export async function mailCount(mailUrl, to) {
  const list = await (await fetch(`${mailUrl}/api/v1/search?limit=50&query=${encodeURIComponent(`to:"${to}"`)}`)).json();
  return list.messages_count ?? list.messages?.length ?? 0;
}

// Deletes every email to an address, so a test reads only its own code.
export async function clearMail(mailUrl, to) {
  await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`, { method: 'DELETE' });
}
