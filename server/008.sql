-- The author can close an answer and say why. It stays readable and can be reopened.
ALTER TABLE posts ADD COLUMN closed TEXT;
ALTER TABLE posts ADD COLUMN closed_note TEXT NOT NULL DEFAULT '';
-- Points at the main question, never at another duplicate.
ALTER TABLE questions ADD COLUMN duplicate TEXT REFERENCES questions;
CREATE INDEX questions_by_main ON questions(duplicate);
-- Reputation offered for a question. The answer that wins it is filled in later.
CREATE TABLE bounties(
 id TEXT PRIMARY KEY, q TEXT NOT NULL REFERENCES questions, amount INTEGER NOT NULL CHECK(amount>0),
 answer TEXT, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(q,answer) REFERENCES posts(q,id)
);
CREATE UNIQUE INDEX one_open_bounty ON bounties(q) WHERE answer IS NULL;
-- Attempts to answer a solved question again from memory. days is the wait until the next one.
CREATE TABLE recalls(
 id TEXT PRIMARY KEY, q TEXT NOT NULL REFERENCES questions, attempt TEXT NOT NULL, author TEXT,
 score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 10), feedback TEXT NOT NULL, days INTEGER NOT NULL,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX recalls_by_question ON recalls(q);
DROP VIEW summaries;
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,viewed,deleted,bookmark,accepted,
 duplicate,(SELECT count(*) FROM questions d WHERE d.duplicate=questions.id) repeats,
 vote,vote+(SELECT count(*) FROM upvotes WHERE q=questions.id) score,
 coalesce((SELECT min(created) FROM revisions WHERE q=questions.id),updated) created,
 coalesce((SELECT CASE WHEN p.bot IS NOT NULL
  AND p.created>=(SELECT max(created) FROM revisions WHERE q=p.q)
  AND NOT EXISTS(SELECT 1 FROM posts a WHERE a.q=p.q AND a.type='answer' AND a.bot=p.bot AND a.deleted IS NULL)
  THEN 'revise' ELSE 'submitted' END
  FROM posts p WHERE p.q=questions.id AND p.type='comment' AND p.parent IS NULL AND p.deleted IS NULL
  ORDER BY p.rowid DESC LIMIT 1),'submitted') status,
 EXISTS(SELECT 1 FROM outcomes o JOIN posts p ON p.id=o.answer WHERE o.q=questions.id AND p.deleted IS NULL AND p.closed IS NULL AND result='worked'
 AND o.rowid=(SELECT max(rowid) FROM outcomes WHERE answer=o.answer)) verified,
 EXISTS(SELECT 1 FROM publications WHERE q=questions.id AND copy IS NOT NULL) published,
 (SELECT count(*) FROM posts WHERE q=questions.id AND type='answer' AND deleted IS NULL AND closed IS NULL) count
 FROM questions;
PRAGMA user_version=8;
