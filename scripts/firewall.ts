import { fileAddresses } from '../shared/addresses.ts';

const LONGEST = 4096;
const quoted = (values: readonly string[]): string => values.map((value) => `"${value}"`).join(' ');

const known = `http.host eq "account.tglstudios.com"
and not starts_with(http.request.uri.path, "/account/")
and not starts_with(http.request.uri.path, "/cdn-cgi/")
and not http.request.uri.path in {${quoted(fileAddresses('public').map(({ address }) => address))}}`;

const games = `http.host eq "account.tglstudios.com"
and http.request.uri.path in {"/account/token" "/account/changes"}
and not ip.src in {GAME_SERVER_IP}`;

if (known.length > LONGEST) throw new Error('The list is too long for one Cloudflare rule.');
console.log(`Cloudflare, tglstudios.com, Security rules, custom rules. Both with the action Block.

Account: known addresses only
${known}

Account: only the game server
${games}`);
