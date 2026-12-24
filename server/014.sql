-- Browsers on other computers that may use this NullPointer. Only a hash is
-- kept, so a copy of the database opens nothing.
CREATE TABLE devices(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, used TEXT
);
PRAGMA user_version=14;
