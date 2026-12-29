import type { Ban } from '../view.ts';
import { STYLE } from './style.ts';

const KEYS = ['keydown', 'keypress', 'keyup'];
const EVENTS = [
  KEYS,
  ['pointerdown', 'pointermove', 'pointerrawupdate', 'pointerup', 'pointercancel'],
  ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel'],
  ['touchstart', 'touchmove', 'touchend', 'touchcancel'],
].flat();

const dateOf = (seconds: number): string =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(seconds * 1000);

export class BanWindow {
  readonly #host = document.createElement('tgl-ban');
  readonly #dialog = document.createElement('dialog');
  readonly #title = document.createElement('h2');
  readonly #reason = document.createElement('p');
  readonly #problem = document.createElement('p');
  readonly #button = document.createElement('button');
  readonly #signOut: () => Promise<boolean>;
  readonly #listening = new AbortController();
  #isWanted = false;

  constructor(signOut: () => Promise<boolean>) {
    this.#signOut = signOut;
    this.#build();
    this.#guard();
  }

  show({ until, reason }: Ban): void {
    this.#isWanted = true;
    this.#title.textContent = until === null ? "You're banned." : `You're banned until ${dateOf(until)}.`;
    this.#reason.textContent = reason === null ? '' : `Reason: ${reason}.`;
    if (!this.#host.isConnected) {
      // A dialog that was removed while open still has the attribute, but isn't modal any more.
      this.#dialog.removeAttribute('open');
      document.body.append(this.#host);
    }
    this.#open();
  }

  hide(): void {
    this.#isWanted = false;
    this.#dialog.close();
    this.#host.remove();
  }

  close(): void {
    this.hide();
    this.#listening.abort();
  }

  #build(): void {
    const appeal = document.createElement('p');
    appeal.textContent = 'To appeal, email support@tglstudios.com.';
    this.#problem.role = 'alert';
    this.#button.type = 'button';
    this.#button.textContent = 'Sign out';
    this.#title.id = 'title';
    this.#dialog.setAttribute('aria-labelledby', this.#title.id);
    this.#dialog.setAttribute('closedby', 'none');
    this.#dialog.tabIndex = -1;
    this.#dialog.append(this.#title, this.#reason, appeal, this.#problem, this.#button);

    // A sheet made by a script is allowed where the page's rules forbid inline styles.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    const root = this.#host.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [sheet];
    root.append(this.#dialog);
  }

  // The game may listen on the window as well, so the events have to stop there.
  #guard(): void {
    const { signal } = this.#listening;
    this.#dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
    });
    this.#dialog.addEventListener('close', () => {
      this.#open();
    });
    for (const type of EVENTS) {
      globalThis.addEventListener(
        type,
        (event) => {
          if (this.#isWanted) this.#take(event);
        },
        { capture: true, passive: !KEYS.includes(type), signal },
      );
    }
  }

  #take(event: Event): void {
    event.stopImmediatePropagation();
    if (event instanceof KeyboardEvent && event.key === 'Escape') event.preventDefault();
    if (event.type === 'click' && event.composedPath().includes(this.#button)) void this.#leave();
  }

  #open(): void {
    if (!this.#isWanted || this.#dialog.open || !this.#host.isConnected) return;
    // Not every phone has a pointer lock.
    if (document.pointerLockElement) document.exitPointerLock();
    this.#dialog.showModal();
    // With the focus on the button, a key that the player is still pressing would sign them out.
    this.#dialog.focus();
    // Showing it has scrolled a long reason down to the button.
    this.#dialog.scrollTop = 0;
  }

  async #leave(): Promise<void> {
    if (this.#button.disabled) return;
    this.#button.disabled = true;
    this.#problem.textContent = '';
    const isOut = await this.#signOut();
    this.#button.disabled = false;
    if (!isOut) this.#problem.textContent = "You couldn't be signed out. Try again.";
  }
}
