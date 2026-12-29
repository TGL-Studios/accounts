import type { AccountView } from '../../shared/answers';
import { load, reason, sendAndGo } from './ask';
import { button, onPress, setText, show, start } from './dom';
import { offerBackToGame } from './methods';

async function open(): Promise<void> {
  const { game, username } = await load<AccountView>('me');
  if (game === null) {
    location.replace('/');
    return;
  }
  setText('#game', `Continue to ${game}`);
  setText('#continue', `Continue as ${username}`);
  onPress(button('#continue'), () => sendAndGo('continue'));
  offerBackToGame(true);
  show('#ready');
  button('#continue').focus();
}

start(async () => {
  try {
    await open();
  } catch (error) {
    if (reason(error) !== 'signed-out') throw error;
    location.replace('/?game');
  }
});
