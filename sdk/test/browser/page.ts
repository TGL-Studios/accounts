import { Account } from '../../src/browser/index.ts';

type Seen = { account: Account; events: string[]; heard: string[] };
declare global {
  // oxlint-disable-next-line vars-on-top, no-var
  var seen: Seen;
}

const events: string[] = [];
const heard: string[] = [];
const account = new Account({
  address: (path) => {
    if (location.hash === '#lost') throw new Error('the game has no address');
    return `/account${path}?side=beta`;
  },
  onChange: (view, before) => {
    events.push(`${before?.state ?? 'nothing'} > ${view.state}`);
  },
  onBan: () => {
    events.push('stop');
  },
  beforeSignOut: () => {
    sessionStorage.setItem('saved', 'yes');
    if (location.hash === '#broken') throw new Error('nothing can be saved any more');
  },
});
globalThis.seen = { account, events, heard };

for (const type of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'click', 'wheel', 'touchstart']) {
  globalThis.addEventListener(type, () => heard.push(type), { capture: true });
}
document.querySelector('#reload')?.append(String(Number(sessionStorage.getItem('loads') ?? 0) + 1));
sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads') ?? 0) + 1));
