-- Several answers can be accepted. The old column stays, unused, because other
-- tables refer to this one.
ALTER TABLE posts ADD COLUMN accepted INTEGER NOT NULL DEFAULT 0 CHECK(accepted IN (0,1));
UPDATE posts SET accepted=1 WHERE id IN (SELECT accepted FROM questions WHERE accepted IS NOT NULL);
UPDATE questions SET accepted=NULL;
-- Meta is about NullPointer itself. Nothing there mixes with the rest.
ALTER TABLE questions ADD COLUMN site TEXT NOT NULL DEFAULT 'main' CHECK(site IN ('main','meta'));
CREATE INDEX questions_by_site ON questions(site);
-- The author's own posts, as on a blog.
CREATE TABLE articles(
 id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, body TEXT NOT NULL,
 posted INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Only a hash is kept, so a copy of the database opens nothing.
CREATE TABLE tokens(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, used TEXT
);
DROP VIEW summaries;
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,viewed,deleted,bookmark,site,
 (SELECT count(*) FROM posts WHERE q=questions.id AND accepted AND deleted IS NULL AND closed IS NULL) accepted,
 closed,closed_note,closed_final,redeemed,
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
PRAGMA user_version=12;
