/**
 * A radio or checkbox changes on screen as soon as it is clicked, before the confirmation
 * dialog. When the player cancels, the saved choice hasn't changed, so Angular has nothing
 * to re-render: this puts the inputs back to match the saved choice.
 */
export function restoreRadios(event: Event, savedValue: string | null): void {
  const input = event.target as HTMLInputElement;
  const group = input.closest('fieldset') ?? input.parentElement?.parentElement;
  group
    ?.querySelectorAll<HTMLInputElement>(`input[type='radio'][name='${input.name}']`)
    .forEach((radio) => (radio.checked = radio.value === savedValue));
}

export function restoreCheckbox(event: Event, checked: boolean): void {
  (event.target as HTMLInputElement).checked = checked;
}
