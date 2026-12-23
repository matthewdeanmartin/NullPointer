-- A moderator's proposed rewrite. It changes nothing until the author uses it.
CREATE TABLE suggestions(
 id TEXT PRIMARY KEY, q TEXT NOT NULL REFERENCES questions ON DELETE CASCADE, version INTEGER NOT NULL,
 bot TEXT NOT NULL, author TEXT NOT NULL, why TEXT NOT NULL, content TEXT NOT NULL CHECK(json_valid(content)),
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','used','dismissed')),
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX suggestions_by_question ON suggestions(q);
PRAGMA user_version=6;
