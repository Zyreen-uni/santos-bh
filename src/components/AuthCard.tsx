import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { enterTarget } from '@/lib/enterKey';

// Enter in a box moves to the next empty box. Once every required box is filled, the browser's own Enter sends the
// form, so onSubmit and its checks stay the same. Enter on a button keeps its own meaning.
function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
  const box = e.target;
  if (e.key !== 'Enter' || e.nativeEvent.isComposing || !(box instanceof HTMLInputElement)) return;
  const boxes = [...e.currentTarget.querySelectorAll('input')];
  const next = enterTarget(boxes.map((b) => ({ value: b.value, required: b.required })), boxes.indexOf(box));
  if (next === 'submit') return;
  e.preventDefault();
  boxes[next].focus();
}

// The form inside the Login / Register card (AuthPage). Compact, so the whole card fits the screen
// without scrolling on a laptop, a tablet and a phone. Design: C-Login.html, C-Register.html, C-Phone.html.
// noValidate: the required boxes are checked by onSubmit with the app's own messages, not the browser's.
export function AuthForm({ onSubmit, children }: { onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return (
    <form onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate className="flex flex-col gap-3.5 short:gap-2.5">
      {children}
    </form>
  );
}

export function AuthHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h1 className="m-0 text-2xl font-extrabold text-navy max-md:text-[22px] short:text-xl">{title}</h1>
      {subtitle && <p className="m-0 text-sm text-muted">{subtitle}</p>}
    </div>
  );
}

export function SubmitButton({ children, busy }: { children: ReactNode; busy: boolean }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="mt-1 cursor-pointer rounded-full border-0 bg-blue px-4 py-3 text-base font-bold text-white hover:bg-blue-hover disabled:opacity-70 short:py-2.5"
    >
      {children}
    </button>
  );
}
