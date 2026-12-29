import type { AccountView } from '../../shared/answers';
import { AccountPage } from './account';
import { load, reason } from './ask';
import { find, show, showError } from './dom';
import { offerBackToGame, offerMethods } from './methods';
import { usePasskey } from './passkeys';

const asked = new URLSearchParams(location.search);
const mayBeSignedIn = document.cookie.includes('__Host-in=1');

function showSignIn(): void {
  document.title = 'TGL | Sign in';
  offerMethods(find('#sign-in', HTMLElement), 'sign-in', () => usePasskey('sign-in'));
  offerBackToGame(asked.has('game') || asked.has('switch'));
  show('#sign-in');
}

if (!mayBeSignedIn || asked.has('switch')) {
  showSignIn();
} else {
  document.title = 'TGL | Your account';
  try {
    new AccountPage(await load<AccountView>('me')).open();
  } catch (error) {
    if (reason(error) !== 'signed-out') showError(error);
    showSignIn();
  }
}
