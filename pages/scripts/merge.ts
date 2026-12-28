import type { PendingView } from '../../shared/answers';
import { load, sendAndGo } from './ask';
import { find, onSubmit, setText, show, start } from './dom';
import { PROVIDER_LABELS } from './messages';

start(async () => {
  const view = await load<PendingView>('pending');
  if (view.step !== 'merge') {
    location.replace('/');
    return;
  }
  setText('#why', `This ${PROVIDER_LABELS[view.provider]} account is already linked to ${view.other}.`);
  setText('#mine', view.mine);
  setText('#other', view.other);
  onSubmit(find('form', HTMLFormElement), (fields) => sendAndGo('merge', { keep: fields.get('keep') }));
  show('#ready');
});
