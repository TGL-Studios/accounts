import { PROVIDER_NAMES, type ProviderName } from '../../shared/answers';
import { sendAndGo } from './ask';
import { button, onPress, show, type Action } from './dom';

type Purpose = 'sign-in' | 'link' | 'confirm';

/** Brings the buttons in one place to life. */
export function offerMethods(place: ParentNode, purpose: Purpose, usePasskey: Action): void {
  for (const provider of PROVIDER_NAMES) {
    onPress(button(`[data-provider='${provider}']`, place), () => sendAndGo('start', { provider, purpose }));
  }
  onPress(button('[data-passkey]', place), usePasskey);
}

export function showProviders(place: ParentNode, isShown: (provider: ProviderName) => boolean): void {
  for (const provider of PROVIDER_NAMES) {
    button(`[data-provider='${provider}']`, place).hidden = !isShown(provider);
  }
}

export function offerBackToGame(hasGame: boolean): void {
  show('#back-to-game', hasGame);
  onPress(button('#back-to-game'), () => sendAndGo('cancel'));
}
