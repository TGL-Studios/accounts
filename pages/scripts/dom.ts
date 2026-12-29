import { Refused } from './ask';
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

const alertNear = (element: Element): HTMLElement => {
  const dialog = element.closest('dialog');
  return dialog === null
    ? find('main > [role=alert]', HTMLElement)
    : find('[role=alert]', HTMLElement, dialog);
};

export function showError(error: unknown, place: HTMLElement = alertNear(document.body)): void {
  const isDismissed = error instanceof DOMException && error.name === 'NotAllowedError';
  if (isDismissed) {
    place.textContent = '';
  } else if (error instanceof Refused) {
    place.textContent = messageFor(error.reason, error.details);
  } else {
    place.textContent = messageFor('unavailable', {});
    reportError(error);
  }
}

export type Action = () => Promise<void> | void;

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

export function start(load: () => Promise<void>): void {
  void load().catch((error: unknown) => {
    showError(error);
  });
}
