-- Times are in seconds.

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  -- 0 until the first change, so a typo at sign-up can be fixed at once.
  named_at INTEGER NOT NULL DEFAULT 0,
  made INTEGER NOT NULL,
  delete_at INTEGER,
  ban_until INTEGER,
  ban_reason TEXT
) STRICT, WITHOUT ROWID;
CREATE INDEX accounts_delete_at ON accounts (delete_at) WHERE delete_at IS NOT NULL;

-- Names in use and blocked old names share one key, so nobody can get a name twice.
CREATE TABLE names (
  key TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  held_until INTEGER
) STRICT, WITHOUT ROWID;

CREATE TABLE logins (
  provider TEXT NOT NULL,
  outer_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  made INTEGER NOT NULL,
  PRIMARY KEY (provider, outer_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX logins_account ON logins (account_id);

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  algorithm INTEGER NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  device TEXT NOT NULL,
  made INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX passkeys_account ON passkeys (account_id);

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  made INTEGER NOT NULL,
  fresh_at INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  device TEXT NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_account ON sessions (account_id);

CREATE TABLE codes (
  hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  expires INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE account_clients (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  first INTEGER NOT NULL,
  PRIMARY KEY (account_id, client_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX codes_account ON codes (account_id);

-- One row for each game that has to hear about it. AUTOINCREMENT, so a number never comes back.
CREATE TABLE changes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  at INTEGER NOT NULL
) STRICT;
CREATE INDEX changes_client ON changes (client_id, seq);
CREATE INDEX changes_account ON changes (account_id);
-- For the accounts that others were merged into.
CREATE INDEX changes_into ON changes (json_extract(data, '$.into')) WHERE kind = 'merged';

-- Steam answers and passkey challenges that were used.
CREATE TABLE spent (
  hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- Sign-ins of banned players whose account is gone. Only a keyed hash.
CREATE TABLE barred (
  hash TEXT PRIMARY KEY,
  until INTEGER NOT NULL,
  reason TEXT
) STRICT, WITHOUT ROWID;

CREATE TABLE counters (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
