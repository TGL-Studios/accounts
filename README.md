# TGL accounts

One account for all TGL Studios games, at [account.tglstudios.com](https://account.tglstudios.com). Players sign in with Google, Discord, Steam, or a passkey, and pick a username. Games send them here and get back who they are.

It's one Node process with an SQLite database, in Docker behind a Cloudflare Tunnel. It has no packages at runtime.

## Run it

You need Node 24.

```sh
npm install
npm run dev
```

http://localhost:8787 then has the whole service, with made-up people instead of the real Google, Discord, and Steam. A game on `http://127.0.0.1:3000` can use it with its normal client ID and the secret `local-secret`.

`npm run check` runs the types, the linter, and the formatting, and looks for unused and repeated code. `npm test` runs the tests, in Chrome, Firefox, and Safari as well. The browsers come from `npx playwright install`.

## Where things are

| Folder        | What it holds                                   |
| ------------- | ----------------------------------------------- |
| `src/`        | The service. `router.ts` lists every address.   |
| `sdk/`        | What games use to sign players in.              |
| `deploy/`     | The container, and the scripts of the server.   |
| `pages/`      | The pages, their styles, and their scripts.     |
| `shared/`     | Types that both use.                            |
| `migrations/` | The database, in numbered steps.                |
| `admin/`      | The commands below.                             |
| `stand-in/`   | The made-up providers for local work and tests. |

## Deploy

A push to `main` runs all checks and builds the image. After an approval in GitHub, the image gets the tag `live`. The server looks at that tag every minute, starts the new version, and goes back to the one before if it doesn't get healthy. GitHub can't sign in to the server. Each deployment takes the accounts offline for a few seconds.

Migrations run when the new version starts, and going back doesn't undo them, so the old code must still work with the new tables. Add columns and tables first, and remove them in a later deployment.

**After adding a page,** update the firewall rule in Cloudflare before you deploy. `npm run firewall` prints it. Without that, Cloudflare blocks the page.

**To go back** to an older version, run the job `production` of its workflow again in GitHub, and approve it.

## The server

It has a Linux user, a disk, and a Docker of its own, which our scripts for servers set up. The folder `deploy/` is copied to `/opt/tgl/accounts`. Commands there run through one script:

```sh
sudo /opt/tgl/server/as-service.sh accounts /opt/tgl/accounts/compose.sh logs --tail 100 accounts
sudo /opt/tgl/server/as-service.sh accounts /opt/tgl/accounts/deploy.sh --retry
```

`setup.sh` is for the first time. It makes the random keys, starts to look for new versions, and lists the secrets that are missing.

## Secrets

They are files that only the containers can read. `set-secret.sh` asks for one without showing it:

```sh
sudo /opt/tgl/server/as-service.sh accounts /opt/tgl/accounts/set-secret.sh google-secret
```

| Name                                                  | What it is                                           |
| ----------------------------------------------------- | ---------------------------------------------------- |
| `cookie-key`, `bar-key`, `backup-token`               | Random. For a new one, add `--random`.               |
| `google-secret`, `discord-secret`, `turnstile-secret` | From Google Cloud, Discord, and Cloudflare Turnstile |
| `alert-webhook`                                       | A webhook of our private Discord channel             |
| `tunnel-token`                                        | From the tunnel in Cloudflare                        |
| `client-…`                                            | One for each game. Only the hash is kept.            |

**To change a key without a gap,** say yes when it asks whether the old one should keep working. It asks this for `cookie-key`, `bar-key`, and every `client-…`. Set it once more to end that: after an hour for `cookie-key`, and once the game uses the new one for `client-…`. Never end it for `bar-key` while a ban from its time lasts.

## Add a game

1. Add it to `src/games/clients.ts` with its ID, its name, and the exact address players return to.
2. Add its `client-…` secret to `deploy/compose.yaml` and `deploy/common.sh`, and copy the folder to the server.
3. Make a secret with `openssl rand -hex 32`. Give it to the game, and type it into `set-secret.sh`.
4. Let the game's server through the second firewall rule.

The game itself uses the SDK. A tag such as `sdk-v1.0.0` releases it.

## Players

These run on your computer, over SSH. Each one says what it will do and waits for a yes.

```sh
./deploy/admin.sh find Name
./deploy/admin.sh ban Name --days 30 --reason "Cheating"
./deploy/admin.sh unban Name
./deploy/admin.sh rename Name NewName --block-old
./deploy/admin.sh block-name Name
./deploy/admin.sh free-name Name
```

A ban counts in every game and lasts for good without `--days`. The player sees the reason. After a forced rename, they can pick another name right away.

## Restore the database

The server makes an encrypted backup every six hours and keeps the newest 28. The private repository `accounts-backup` keeps a copy of each for 30 days, and its `restore.sh` opens one and prints the command that puts it in place.

The games then read the list of changes from the start. Accounts deleted since that backup are back, so delete them again. The database from before stays on the server, unencrypted, until you delete it.

## License

Copyright 2026 byteful studios LLC. The code is under the [GNU AGPL, version 3 only](LICENSE): whoever changes it and runs it for others has to share their source as well. The TGL Studios name and logo are not covered by it, all rights reserved. The logos of Google, Discord, and Steam belong to them. The fonts, Overpass and Google Sans, are under the SIL Open Font License.
