-- The provider CHECK cannot be altered in place, so both tables are rebuilt.
CREATE TABLE profiles_next (
 id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 provider TEXT NOT NULL CHECK(provider IN ('ollama','openrouter','practice','claude','codex')),
 model TEXT NOT NULL, route TEXT NOT NULL, card TEXT NOT NULL
);
INSERT INTO profiles_next SELECT * FROM profiles ORDER BY rowid;
CREATE TABLE preferences_next (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 active TEXT REFERENCES profiles_next NOT NULL,
 inbox_read INTEGER NOT NULL DEFAULT 0
);
INSERT INTO preferences_next SELECT * FROM preferences;
DROP TABLE preferences;
DROP TABLE profiles;
ALTER TABLE profiles_next RENAME TO profiles;
ALTER TABLE preferences_next RENAME TO preferences;
-- A user may already have called a character "Claude" or "Codex".
INSERT INTO profiles SELECT 'claude',CASE WHEN EXISTS(SELECT 1 FROM profiles WHERE name='Claude') THEN 'Claude (installed app)' ELSE 'Claude' END,'claude','','','';
INSERT INTO profiles SELECT 'codex',CASE WHEN EXISTS(SELECT 1 FROM profiles WHERE name='Codex') THEN 'Codex (installed app)' ELSE 'Codex' END,'codex','','','';
UPDATE profiles SET model='openai/gpt-6-luna',route='openai' WHERE id='openrouter' AND model='';
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
ALTER TABLE runs ADD COLUMN error TEXT;
PRAGMA user_version=3;
