import type { AccountView, ProviderName } from '../../shared/answers';
import { load, reason, send, sendAndGo } from './ask';
import { askIfSure, closeDialog, dialog, openDialog, prepareDialogs } from './dialogs';
import { button, find, onPress, onSubmit, setText, show, type Action } from './dom';
import { dateOf, PROVIDER_LABELS } from './messages';
import { offerMethods, showProviders } from './methods';
import { addPasskey, usePasskey } from './passkeys';

/** A change that needs a recent sign-in. Its name survives the way to the provider and back. */
type Step = 'add' | 'delete' | `unlink ${string}` | `remove ${string}`;
type Removal = { step: Step; title: string; yes: string; remove: () => Promise<unknown> };

const UNFINISHED = 'unfinished-step';

function confirmFirst(step: Step): void {
  sessionStorage.setItem(UNFINISHED, step);
  openDialog('confirm');
}

/** The page can be open for longer than a sign-in counts as recent. */
async function orConfirm(step: Step, action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (reason(error) !== 'not-fresh') throw error;
    confirmFirst(step);
  }
}

export class AccountPage {
  readonly #steps = new Map<string, () => void>();
  #view: AccountView;

  constructor(view: AccountView) {
    this.#view = view;
  }

  open(): void {
    prepareDialogs();
    this.#prepareUsername();
    this.#prepareMethods();
    this.#prepareLeaving();
    this.#offerGame();
    this.#render();
    show('#account');
    this.#finishStep();
  }

  #begin(step: Step): void {
    if (this.#view.fresh) this.#steps.get(step)?.();
    else confirmFirst(step);
  }

  /** Goes on where somebody had to confirm who they are. */
  #finishStep(): void {
    const step = sessionStorage.getItem(UNFINISHED) ?? '';
    sessionStorage.removeItem(UNFINISHED);
    if (this.#view.fresh) this.#steps.get(step)?.();
  }

  async #change(change: () => Promise<unknown>): Promise<void> {
    await change();
    this.#view = await load<AccountView>('me');
    this.#render();
    closeDialog();
  }

  #prepareUsername(): void {
    onPress(button('#open-rename'), () => openDialog('rename'));
    onSubmit(find('#rename form', HTMLFormElement), (fields) =>
      this.#change(() => send('username', { username: fields.get('username') })),
    );
  }

  #prepareMethods(): void {
    this.#steps.set('add', () => openDialog('add'));
    onPress(button('#open-add'), () => this.#begin('add'));
    offerMethods(dialog('add'), 'link', () => orConfirm('add', () => this.#change(addPasskey)));
    offerMethods(dialog('confirm'), 'confirm', () => usePasskey('confirm'));
  }

  #prepareLeaving(): void {
    onPress(button('#sign-out'), () => sendAndGo('signout'));
    onPress(button('#sign-out-everywhere'), () =>
      askIfSure({
        title: 'Sign out everywhere?',
        text: 'This includes this device and all TGL games.',
        yes: 'Sign out',
        action: () => sendAndGo('signout-everywhere'),
      }),
    );
    onPress(button('#open-delete'), () => this.#begin('delete'));
    this.#steps.set('delete', () =>
      askIfSure({
        title: 'Delete account?',
        text: 'Your account and all game progress will be deleted in 7 days. To cancel, sign in before then.',
        yes: 'Delete account',
        action: () => orConfirm('delete', () => sendAndGo('delete')),
      }),
    );
  }

  #offerGame(): void {
    const { game } = this.#view;
    if (game === null) return;
    setText('#continue', `Continue to ${game}`);
    onPress(button('#continue'), () => sendAndGo('continue'));
    show('#waiting');
  }

  #render(): void {
    this.#renderUsername();
    this.#renderMethods();
    this.#renderDevices();
    const games = this.#view.games.map((game) => line(game));
    find('#games ul', HTMLUListElement).replaceChildren(...games);
    show('#games', games.length > 0);
  }

  #renderUsername(): void {
    const { username, renameAt } = this.#view;
    const canRename = renameAt * 1000 <= Date.now();
    setText('#name', username);
    setText('#rename-later', `You can change your username again on ${dateOf(renameAt)}.`);
    show('#rename-later', !canRename);
    show('#open-rename', canRename);
  }

  #renderMethods(): void {
    const { logins, passkeys } = this.#view;
    const linked = logins.map(({ ref, provider }) => {
      const name = PROVIDER_LABELS[provider];
      if (logins.length === 1) return line(name);
      return this.#removable(name, {
        step: `unlink ${ref}`,
        title: `Unlink ${name}?`,
        yes: 'Unlink',
        remove: () => send('unlink', { ref }),
      });
    });
    const added = passkeys.map(({ ref, device }) =>
      this.#removable(`Passkey (${device})`, {
        step: `remove ${ref}`,
        title: 'Remove passkey?',
        yes: 'Remove',
        remove: () => send('passkey/remove', { ref }),
      }),
    );
    find('#methods', HTMLUListElement).replaceChildren(...linked, ...added);
    const isLinked = (provider: ProviderName): boolean => logins.some((login) => login.provider === provider);
    showProviders(dialog('add'), (provider) => !isLinked(provider));
    showProviders(dialog('confirm'), isLinked);
    button('[data-passkey]', dialog('confirm')).hidden = passkeys.length === 0;
  }

  #removable(name: string, { step, title, yes, remove }: Removal): HTMLLIElement {
    this.#steps.set(step, () =>
      askIfSure({
        title,
        text: "You won't be able to sign in with it anymore.",
        yes,
        action: () => orConfirm(step, () => this.#change(remove)),
      }),
    );
    return line(name, yes, () => this.#begin(step));
  }

  #renderDevices(): void {
    const lines = this.#view.sessions.map(({ ref, device, seen, here }) =>
      here
        ? line(`${device} (this device)`)
        : line(`${device} (${dateOf(seen)})`, 'Sign out', () =>
            this.#change(() => send('sessions/end', { ref })),
          ),
    );
    find('#devices', HTMLUListElement).replaceChildren(...lines);
  }
}

function line(text: string, label?: string, action?: Action): HTMLLIElement {
  const item = document.createElement('li');
  const words = document.createElement('span');
  words.textContent = text;
  item.append(words);
  if (label !== undefined && action !== undefined) {
    const made = document.createElement('button');
    made.className = 'plain';
    made.textContent = label;
    onPress(made, action);
    item.append(made);
  }
  return item;
}
