-- Voices can grade each other's answers and vote to close questions. Both are off by default.
-- closed_final means the author decided, so voices cannot change it any more.
ALTER TABLE questions ADD COLUMN closed TEXT;
ALTER TABLE questions ADD COLUMN closed_note TEXT NOT NULL DEFAULT '';
ALTER TABLE questions ADD COLUMN closed_final INTEGER NOT NULL DEFAULT 0;
ALTER TABLE questions ADD COLUMN redeemed INTEGER NOT NULL DEFAULT 0;
CREATE TABLE close_votes(
 q TEXT NOT NULL REFERENCES questions ON DELETE CASCADE, bot TEXT NOT NULL, author TEXT NOT NULL, version INTEGER NOT NULL,
 reason TEXT, why TEXT NOT NULL, target TEXT, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(q,bot)
);
-- edits is how often the answer had been edited, so a later edit makes a review out of date.
CREATE TABLE peer_reviews(
 answer TEXT NOT NULL REFERENCES posts, q TEXT NOT NULL REFERENCES questions, bot TEXT NOT NULL, author TEXT NOT NULL,
 vote INTEGER NOT NULL CHECK(vote IN (-1,0,1)), scores TEXT NOT NULL CHECK(json_valid(scores)), why TEXT NOT NULL,
 edits INTEGER NOT NULL, comment TEXT REFERENCES posts, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(answer,bot)
);
CREATE INDEX peer_reviews_by_question ON peer_reviews(q);
DROP VIEW summaries;
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,viewed,deleted,bookmark,accepted,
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
PRAGMA user_version=9;
