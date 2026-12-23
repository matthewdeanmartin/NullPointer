CREATE TABLE profiles (
 id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
 provider TEXT NOT NULL CHECK(provider IN ('ollama','openrouter','practice')),
 model TEXT NOT NULL, route TEXT NOT NULL, card TEXT NOT NULL
);
INSERT INTO profiles VALUES
 ('practice','Practice','practice','Simulator','',''),
 ('openrouter','OpenRouter','openrouter','','',''),
 ('ollama','Ollama','ollama','','','');
CREATE TABLE preferences (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 active TEXT REFERENCES profiles NOT NULL,
 inbox_read INTEGER NOT NULL DEFAULT 0
);
INSERT INTO preferences VALUES(1,'practice',0);
CREATE TABLE public_ids(q TEXT PRIMARY KEY REFERENCES questions,slug TEXT UNIQUE NOT NULL);
INSERT INTO public_ids SELECT q,slug FROM publications;
CREATE TABLE site_exports(digest TEXT NOT NULL,base TEXT NOT NULL,withdraw INTEGER NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP);
ALTER TABLE tags ADD COLUMN description TEXT NOT NULL DEFAULT '';
PRAGMA user_version=2;
