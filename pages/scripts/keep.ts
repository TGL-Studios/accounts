import type { PendingView } from '../../shared/answers';
import { load, sendAndGo } from './ask';
import { button, onPress, setText, show, start } from './dom';
import { dateOf } from './messages';

start(async () => {
  const view = await load<PendingView>('pending');
  if (view.step !== 'keep') {
    location.replace('/');
    return;
  }
  setText('#question', `Keep ${view.username}?`);
  setText('#when', `This account will be deleted on ${dateOf(view.deleteAt)}.`);
  onPress(button('#keep'), () => sendAndGo('keep'));
  show('#ready');
});
