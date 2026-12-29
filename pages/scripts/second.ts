import type { AccountView } from '../../shared/answers';
import { load, sendAndGo } from './ask';
import { button, find, onPress, show, start } from './dom';
import { offerMethods, showProviders } from './methods';
import { addPasskey } from './passkeys';

const goOn = (): Promise<void> => sendAndGo('continue');

start(async () => {
  const place = find('#ready', HTMLElement);
  onPress(button('#not-now'), goOn);
  offerMethods(place, 'link', async () => {
    await addPasskey();
    await goOn();
  });
  const { logins } = await load<AccountView>('me');
  showProviders(place, (provider) => !logins.some((login) => login.provider === provider));
  show('#ready');
});
