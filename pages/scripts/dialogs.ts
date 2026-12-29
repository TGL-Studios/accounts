import { button, find, onPress, setText, type Action } from './dom';

type DialogName = 'rename' | 'add' | 'confirm' | 'sure';

export const dialog = (name: DialogName): HTMLDialogElement => find(`#${name}`, HTMLDialogElement);

export function closeDialog(): void {
  document.querySelector<HTMLDialogElement>('dialog[open]')?.close();
}

export function openDialog(name: DialogName): void {
  closeDialog();
  const opened = dialog(name);
  const form = opened.querySelector('form');
  form?.reset();
  find('[role=alert]', HTMLElement, opened).textContent = '';
  opened.showModal();
  // The browser focuses the first button, which then looks chosen.
  if (form === null) opened.focus();
}

type Question = { title: string; text: string; yes: string; action: Action };

let answerYes: Action = closeDialog;

export function askIfSure({ title, text, yes, action }: Question): void {
  setText('#sure-title', title);
  setText('#sure-text', text);
  setText('#sure-yes', yes);
  answerYes = action;
  openDialog('sure');
}

export function prepareDialogs(): void {
  onPress(button('#sure-yes'), () => answerYes());
  for (const element of document.querySelectorAll('dialog')) {
    button('[data-close]', element).addEventListener('click', closeDialog);
    // Only a press on the tinted page has the dialog itself as its target.
    element.addEventListener('mousedown', ({ target }) => {
      if (target === element) closeDialog();
    });
  }
}
