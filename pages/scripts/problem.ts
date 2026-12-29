import type { PendingView } from '../../shared/answers';
import { load } from './ask';
import { setText, show, start } from './dom';
import { dateOf, messageFor, reasonFrom } from './messages';
import { offerBackToGame } from './methods';

const asked = new URLSearchParams(location.search);
const why = reasonFrom(asked.get('why') ?? '');

setText('#what', messageFor(why, { provider: asked.get('provider') }));
offerBackToGame(asked.has('game'));

if (why === 'banned') {
  start(async () => {
    const view = await load<PendingView>('pending');
    if (view.step !== 'banned') return;
    setText('#what', view.until === null ? "You're banned." : `You're banned until ${dateOf(view.until)}.`);
    const because = view.reason === null ? '' : `Reason: ${view.reason}. `;
    setText('#more', `${because}To appeal, email support@tglstudios.com.`);
    show('#more');
    show('#again', false);
  });
}
