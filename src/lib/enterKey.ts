// Enter on Login and Register (M23): the boxes in screen order and the one the cursor is in.
// Returns the box to move to: the next empty one after this box, or else the first empty required one.
// Returns "submit" when every required box is filled, so Enter logs in or registers like the button.
export function enterTarget(fields: { value: string; required: boolean }[], current: number): number | 'submit' {
  const empty = (i: number) => !fields[i].value.trim();
  if (fields.every((f, i) => !f.required || !empty(i))) return 'submit';
  for (let i = current + 1; i < fields.length; i++) if (empty(i)) return i;
  return fields.findIndex((f, i) => f.required && empty(i));
}
