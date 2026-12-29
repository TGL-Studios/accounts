import { Account } from '../../src/browser/index.ts';

/** What the test looks at. */
type Seen = { account: Account; events: string[]; heard: string[] };
declare global {
  // oxlint-disable-next-line vars-on-top, no-var
  var seen: Seen;
}

const events: string[] = [];
const heard: string[] = [];
const account = new Account({
  address: (path) => `/account${path}?side=beta`,
  onChange: (view, before) => {
    events.push(`${before?.state ?? 'nothing'} > ${view.state}`);
  },
  onBan: () => {
    events.push('stop');
  },
  beforeSignOut: () => {
    // Survives the reload that follows.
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
