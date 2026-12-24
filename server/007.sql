-- The author's own vote on a question, like the one posts already have.
ALTER TABLE questions ADD COLUMN vote INTEGER NOT NULL DEFAULT 0 CHECK(vote IN (-1,0,1));
-- A voice votes for a question that passes its check. One vote per voice.
CREATE TABLE upvotes(
 q TEXT NOT NULL REFERENCES questions ON DELETE CASCADE, bot TEXT NOT NULL, author TEXT NOT NULL,
 version INTEGER NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(q,bot)
);
DROP VIEW summaries;
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,viewed,deleted,bookmark,accepted,
 vote,vote+(SELECT count(*) FROM upvotes WHERE q=questions.id) score,
 coalesce((SELECT min(created) FROM revisions WHERE q=questions.id),updated) created,
 coalesce((SELECT CASE WHEN p.bot IS NOT NULL
  AND p.created>=(SELECT max(created) FROM revisions WHERE q=p.q)
  AND NOT EXISTS(SELECT 1 FROM posts a WHERE a.q=p.q AND a.type='answer' AND a.bot=p.bot AND a.deleted IS NULL)
  THEN 'revise' ELSE 'submitted' END
  FROM posts p WHERE p.q=questions.id AND p.type='comment' AND p.parent IS NULL AND p.deleted IS NULL
  ORDER BY p.rowid DESC LIMIT 1),'submitted') status,
 EXISTS(SELECT 1 FROM outcomes o JOIN posts p ON p.id=o.answer WHERE o.q=questions.id AND p.deleted IS NULL AND result='worked'
 AND o.rowid=(SELECT max(rowid) FROM outcomes WHERE answer=o.answer)) verified,
 EXISTS(SELECT 1 FROM publications WHERE q=questions.id AND copy IS NOT NULL) published,
 (SELECT count(*) FROM posts WHERE q=questions.id AND type='answer' AND deleted IS NULL) count
 FROM questions;
PRAGMA user_version=7;
