import type { Next, PendingView } from '../../shared/answers';
import { load, reason, send } from './ask';
import { find, onSubmit, show, start } from './dom';
import { askTurnstile } from './turnstile';
import { offerBackToGame } from './methods';

start(async () => {
  const view = await load<PendingView>('pending');
  if (view.step !== 'create') {
    location.replace('/');
    return;
  }
  const human = view.turnstile === null ? undefined : await askTurnstile(view.turnstile);
  onSubmit(find('form', HTMLFormElement), async (fields) => {
    try {
      const { to } = await send<Next>('create', { username: fields.get('username'), human: human?.token() });
      location.replace(to);
    } catch (error) {
      if (reason(error) !== 'name-form') human?.renew();
      find('#username', HTMLInputElement).focus();
      throw error;
    }
  });
  offerBackToGame(view.game !== null);
  show('#ready');
  find('#username', HTMLInputElement).focus();
});
