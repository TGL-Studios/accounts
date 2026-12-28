# TGL accounts

One account for all TGL Studios games, at [account.tglstudios.com](https://account.tglstudios.com). Players sign in with Google, Discord, Steam, or a passkey, and pick a username. Games send them here and get back who they are.

It's one Cloudflare Worker with a D1 database. It has no packages at runtime.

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
| `src/`        | The Worker. `router.ts` lists every address.    |
| `pages/`      | The pages, their styles, and their scripts.     |
| `shared/`     | Types that both use.                            |
| `migrations/` | The database, in numbered steps.                |
| `admin/`      | The commands below.                             |
| `stand-in/`   | The made-up providers for local work and tests. |

## Deploy

A push to `main` runs all checks, then updates the test copy at account-test.tglstudios.com. The real one waits for an approval in GitHub.

A migration runs before the new code, so the old code must still work with it. Add columns and tables first, and remove them in a later deployment.

**After adding a page,** update the firewall rule in Cloudflare before you push. `npm run firewall` prints it. Without that, Cloudflare blocks the page, and the deployment stops at the test copy.

**To go back** to the version before: `npx wrangler rollback --env production`. The database stays as it is.

## Secrets

Each one is typed in with `npx wrangler secret put NAME --env production`, or `--env test`.

| Name                                                  | What it is                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `COOKIE_KEY`, `BAR_KEY`                               | 32 random bytes each, from the first command below            |
| `GOOGLE_SECRET`, `DISCORD_SECRET`, `TURNSTILE_SECRET` | From Google Cloud, Discord, and Cloudflare Turnstile          |
| `ALERT_WEBHOOK`                                       | A webhook of our private Discord channel                      |
| `CLOUDFLARE_ACCOUNT`, `USAGE_KEY`                     | The account ID, and an API token that can only read analytics |
| `CLIENT_…`                                            | One for each game: the hash of its secret, never the secret   |

```sh
# A new key, or a new secret for a game
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='

# The hash of a game's secret. It asks for the secret without showing it.
read -rs SECRET && printf %s "$SECRET" | openssl dgst -sha256 -binary | openssl base64 | tr '+/' '-_' | tr -d '='
```

**To change a key without a gap,** put in the new and the old value with a comma between them: `new,old`. This works for `COOKIE_KEY`, `BAR_KEY`, and every `CLIENT_…`. Take the old one out later: after an hour for `COOKIE_KEY`, and once the game uses the new one for `CLIENT_…`. Keep the old `BAR_KEY` for as long as a ban from its time lasts.

## Add a game

1. Add it to `src/games/clients.ts` with its ID, its name, and the exact address players return to.
2. Add its `CLIENT_…` secret to `wrangler.jsonc`, in all three places.
3. Make a secret for it, and put the hash into the test copy and production.
4. Let its server through the second firewall rule.

## Players

These run on your computer with your Cloudflare sign-in. Each one says what it will do and waits for a yes. Add `--test` for the test copy or `--local` for this computer.

```sh
npm run admin -- find Name
npm run admin -- ban Name --days 30 --reason "Cheating"
npm run admin -- unban Name
npm run admin -- rename Name NewName --block-old
npm run admin -- block-name Name
npm run admin -- free-name Name
```

A ban counts in every game and lasts for good without `--days`. The player sees the reason. After a forced rename, they can pick another name right away.

## Restore the database

**From the last 7 days,** Cloudflare can turn it back to any minute:

```sh
npx wrangler d1 time-travel restore accounts --env production --timestamp 2026-12-28T12:00:00Z
```

**From a nightly backup:** download it from the `accounts-backup` repository, then:

```sh
age --decrypt --identity key.txt --output accounts.sql accounts.sql.age
npx wrangler d1 create accounts-2 --location enam
npx wrangler d1 execute accounts-2 --remote --file accounts.sql
```

Put the new name and ID into `wrangler.jsonc`, and delete `accounts.sql`.

**After both,** give `FEED` a new name in `wrangler.jsonc`, such as `production-2`, and deploy. The games then read the list of changes from the start. Accounts deleted since that moment are back, so delete them again.

## License

Copyright 2026 byteful studios LLC. The code is under the [GNU AGPL, version 3 only](LICENSE): whoever changes it and runs it for others has to share their source as well. The TGL Studios name and logo are not covered by it, all rights reserved. The logos of Google, Discord, and Steam belong to them. The fonts, Overpass and Google Sans, are under the SIL Open Font License.
