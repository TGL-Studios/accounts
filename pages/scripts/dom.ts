import { reason, Refused } from './ask';
import { messageFor } from './messages';

export function find<E extends Element>(selector: string, type: new () => E, root: ParentNode = document): E {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) throw new TypeError(`${selector} is missing.`);
  return element;
}

export const button = (selector: string, root?: ParentNode): HTMLButtonElement =>
  find(selector, HTMLButtonElement, root);

export function setText(selector: string, text: string): void {
  find(selector, HTMLElement).textContent = text;
}

export function show(selector: string, isShown = true): void {
  find(selector, HTMLElement).hidden = !isShown;
}

/** The line for errors in the open dialog, or on the page. */
const alertNear = (element: Element): HTMLElement => {
  const dialog = element.closest('dialog');
  return dialog === null
    ? find('main > [role=alert]', HTMLElement)
    : find('[role=alert]', HTMLElement, dialog);
};

export function showError(error: unknown, place: HTMLElement = alertNear(document.body)): void {
  const isDismissed = error instanceof DOMException && error.name === 'NotAllowedError';
  place.textContent = isDismissed
    ? ''
    : messageFor(reason(error), error instanceof Refused ? error.details : {});
}

export type Action = () => Promise<void> | void;

/** Runs one action at a time and shows what went wrong. */
async function run(pressed: HTMLButtonElement, action: Action): Promise<void> {
  const place = alertNear(pressed);
  place.textContent = '';
  pressed.disabled = true;
  try {
    await action();
  } catch (error) {
    showError(error, place);
  } finally {
    pressed.disabled = false;
  }
}

export function onPress(pressed: HTMLButtonElement, action: Action): void {
  pressed.addEventListener('click', () => void run(pressed, action));
}

export function onSubmit(form: HTMLFormElement, action: (fields: FormData) => Promise<void>): void {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run(find('button', HTMLButtonElement, form), () => action(new FormData(form)));
  });
}

/** Fills a page once its data is here, and never leaves it empty. */
export function start(load: () => Promise<void>): void {
  void load().catch((error: unknown) => {
    showError(error);
  });
}
