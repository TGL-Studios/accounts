# TGL accounts

One account for every TGL Studios game, at [account.tglstudios.com](https://account.tglstudios.com). Players sign in with Google, Discord, Steam, or a passkey, and pick a username. Games send them here and get back who they are.

## What we believe

**What we don't have can't leak.** There are no passwords here. We store no email addresses, real names, friends lists, or IP addresses, only the ID that Google, Discord, or Steam gives an account. Sessions and codes are kept as hashes.

**A game is a guest.** It learns a player's ID and username, and hears when they change. Only a game that had accounts of its own before may see the linked ones, to find its old players. No game ever sees our sessions, so a hole in one doesn't open the others.

**Small enough to read.** One process, one SQLite file, and no packages at runtime. We'd rather have something you can read in an afternoon than a cluster.

**Fail loudly.** What can go wrong has an answer for the player. Everything else is a bug and gets reported, not caught and forgotten.

**Leaving is easy.** Deleting an account takes one button, and every game has to follow.

## Run it

You need Node 24.

```sh
npm install
npm run dev
```

Everything then runs at http://localhost:8787, with made-up people in place of the real Google, Discord, and Steam. Every change has to pass `npm run check` and `npm test`. The tests also need [age](https://github.com/FiloSottile/age) and the browsers from `npx playwright install`.

A good place to start reading is [`src/router.ts`](src/router.ts), which lists every address. Games use the package in [`sdk/`](sdk).

## License

Copyright 2026 byteful studios LLC. The code is under the [GNU AGPL, version 3 only](LICENSE): if you change it and run it for others, share your source with them as well.

The TGL Studios name and logo are not covered by it. The logos of Google, Discord, and Steam belong to them. The fonts, Overpass and Google Sans, are under the SIL Open Font License.
