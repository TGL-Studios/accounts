# TGL accounts for games

Lets players sign in to a game with their TGL account. The package has three parts:

- `@tglstudios/accounts/server` for the game's server. It needs Node 24 and keeps a few tables in the game's own SQLite database.
- `@tglstudios/accounts/browser` for the game's page. It only talks to the game's server.
- `@tglstudios/accounts/stand-in` is a fake account service for tests, and for playing on your own computer.

```sh
npm install https://github.com/TGL-Studios/accounts/releases/download/sdk-v1.0.0/tglstudios-accounts-1.0.0.tgz
```

It has no dependencies. For the types of the server part, a TypeScript project also needs `@types/node`.

## Server

```ts
import { createServer } from 'node:http';
import { Accounts } from '@tglstudios/accounts/server';

const accounts = new Accounts({
  client: { id: 'my-game', secret: process.env.TGL_SECRET ?? '' },
  origin: 'https://game.example.com',
  returnPath: '/account/back/tgl',
  database,
  game: {
    merge(from, into) {
      moveSaves.run(into, from);
    },
    remove(id) {
      deleteSaves.run(id);
    },
    disconnect(id) {
      closeSocketsOf(id);
    },
  },
});

createServer(async (request, response) => {
  if (await accounts.answer(request, response)) return;
  const player = accounts.player(request);
  if (player === undefined) return accounts.refuse(request, response);
  // player.id and player.username
});
```

- `answer` handles `GET /account`, `GET /account/in`, `POST /account/out`, and the return path. It returns `false` for everything else. `basePath` changes the `/account`.
- `player` tells you who sent a request. It returns nobody for a banned player and also works for the request that opens a WebSocket.
- `refuse` answers with 401, or with 403 if the player is banned.
- `close` stops everything. Call it before you close the database.
- The option `log` gets a line of text when something goes wrong, instead of `console.error`.

The return address, which is `origin` and `returnPath` together, has to be registered with the account service.

### What the game has to do

- `merge(from, into)`: two accounts became one. Give everything of `from` to `into`, who may already have something.
- `remove(id)`: the account was deleted. Delete everything you have about it.
- `disconnect(id)`: the player was banned, signed out everywhere, or lost the account. Close their open connections. The server reads such changes every five minutes and with each sign-in.
- `arrive(player, logins)`, optional: someone has signed in. `logins` lists their Google, Discord, and Steam IDs if the game is allowed to see them, which is only for moving old players over.

`arrive`, `merge`, and `remove` run inside a transaction on your database. They can't be async and must not begin a transaction. Nothing else may hold one open while it waits for something. If `merge` or `remove` throws, its work is undone and it runs again later.

Save things under `player.id`, because the username can change. The ID is the same in all of our games, so don't show it to other players.

## Browser

```ts
import { Account } from '@tglstudios/accounts/browser';

const account = new Account({
  onChange(view, before) {
    // view.state is 'signed-out', 'signed-in', or 'banned'
  },
  onBan() {
    stopTheGame();
  },
});

signInButton.onclick = () => account.signIn();
```

- Create it before the game listens for keys and pointers. Otherwise they still reach the game behind the ban window.
- `account.view` is who is here. It is undefined until the first answer, which `account.ready` waits for. While the server can't be reached, it stays as it was.
- `account.outcome` is `in`, `cancelled`, `failed`, or `down` if the player just came back from signing in.
- `account.heard(response)` belongs after every request to your server. It asks who is here again after a 401 or 403.
- `account.signIn(to)` leaves the page and comes back to `to`, or to the same page. `account.signInAddress(to)` is only the address.
- `account.signOut()` returns `false` if it didn't work. Save the player's things before you call it.

`onChange` also runs when the player's ID is different, because someone else signed in or because two accounts were merged. Compare `view.id` with `before.id`.

The ban window opens and closes by itself, and the page reloads when the ban is over. `beforeSignOut` is for work that must be done before its button signs the player out. It gets 8 seconds. `reload` replaces the reload. If your server needs more in its addresses, build them with `address: (path) => '/account' + path + '?side=beta'`.

The window uses the page's font. Its colors are these custom properties: `--tgl-window`, `--tgl-text`, `--tgl-accent`, `--tgl-button`, `--tgl-button-text`, and `--tgl-button-side`.

## Stand-in

```ts
import { StandIn } from '@tglstudios/accounts/stand-in';

const service = await StandIn.open({
  port: 8787,
  clients: [{ id: 'my-game', secrets: ['local'], returnAddress: 'http://localhost:3000/account/back/tgl' }],
});
```

Give the server `service: service.origin`. The sign-in page asks for any name. In a test, `service.username = 'Ada'` signs Ada in without a page.

`ban`, `unban`, `rename`, `merge`, `delete`, and `signOutEverywhere` do what the real service would tell the game. A ban without `until` is for good. `link` adds a Google, Discord, or Steam ID. `trouble` makes the service fail, and `backUp` and `restore` replace its database with an older copy. The game hears about changes when its server starts, every five minutes, and with each sign-in.

## The protocol

For an SDK in another language. `src/contract.ts` has the exact answers, and all times are in seconds.

1. Send the browser to `GET /account/authorize` with `response_type=code`, `client_id`, `redirect_uri`, a random `state`, `code_challenge`, and `code_challenge_method=S256`. Keep the state and the verifier where only this browser can bring them back.
2. The browser returns with `code`, `state`, and `iss`, or with `error=access_denied` if the player cancelled. Check that the state belongs to this browser and wasn't used before, and that `iss` is the address of the service.
3. A code looks like `random.seal`, with a second seal while the game's secret is being changed. One of them has to be `base64url(HMAC-SHA256(SHA-256(secret), "code:" + random + ":" + state))`, where the key is the 32 bytes of the hash. If none is, the code is made up. Don't send it to the service.
4. Send `POST /account/token` with the client ID and the secret as Basic auth, and `grant_type=authorization_code`, `code`, `code_verifier`, and `redirect_uri` as a form. Add `feed` and `after`, your position in the list of changes, to get the news with the answer. A code works once and for 60 seconds.
5. Read `GET /account/changes?feed=&after=` with the same Basic auth every five minutes. Store the changes and the new position (`feed` and `last`) in one transaction. If `more` is true, ask again after a few seconds. If `reset` is true, start over with the new `feed` and `after=0`. Skip kinds you don't know. A ban whose `until` is `null` is for good, and `merged` has no `username` if that account has been deleted since.
6. Respect `Retry-After`, and wait longer after each failure.

Keep a banned player's session and answer them yourself. If you end it, their next step is another sign-in at the account service.

## Working on it

Run these in the folder above, which has the tools:

```sh
npx tsc -p sdk
npx tsc -p sdk/test
npx vitest run --root sdk
npx playwright test --config sdk/playwright.config.ts
```

The code is under the AGPL-3.0. The TGL Studios name and logo are not covered by it.
