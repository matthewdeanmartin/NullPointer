-- Runs with foreign keys off: posts is rebuilt because one turn can now make
-- several posts. rowids are kept, since the inbox remembers one.
DROP VIEW documents;
DROP VIEW summaries;
CREATE TABLE posts_next(
 id TEXT PRIMARY KEY, q TEXT, version INTEGER, type TEXT CHECK(type IN ('answer','comment')),
 parent TEXT, author TEXT NOT NULL, run TEXT REFERENCES runs, body TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP,
 deleted TEXT, vote INTEGER NOT NULL DEFAULT 0 CHECK(vote IN (-1,0,1)), bot TEXT,
 UNIQUE(q,id), FOREIGN KEY(q,version) REFERENCES revisions, FOREIGN KEY(q,parent) REFERENCES posts(q,id)
);
INSERT INTO posts_next(rowid,id,q,version,type,parent,author,run,body,created,deleted,vote,bot)
 SELECT p.rowid,p.id,p.q,p.version,p.type,p.parent,p.author,p.run,p.body,p.created,p.deleted,p.vote,
 CASE WHEN p.run IS NULL THEN NULL ELSE coalesce(json_extract(r.spec,'$.persona.id'),json_extract(r.spec,'$.provider')) END
 FROM posts p LEFT JOIN runs r ON r.key=p.run ORDER BY p.rowid;
DROP TABLE posts;
ALTER TABLE posts_next RENAME TO posts;
CREATE INDEX posts_by_question ON posts(q);
ALTER TABLE profiles ADD COLUMN effort TEXT NOT NULL DEFAULT '';
CREATE VIEW documents AS
 SELECT id q,NULL post,json_extract(draft,'$.title') title,json_extract(draft,'$.body') body,
 (SELECT group_concat(tag,' ') FROM labels WHERE q=questions.id) tags FROM questions WHERE deleted IS NULL
 UNION ALL SELECT q,id,'',body,'' FROM posts WHERE deleted IS NULL
 AND q IN (SELECT id FROM questions WHERE deleted IS NULL)
 UNION ALL SELECT o.q,answer,'',environment||' '||note,'' FROM outcomes o JOIN posts p ON p.id=o.answer
 WHERE p.deleted IS NULL AND o.q IN (SELECT id FROM questions WHERE deleted IS NULL);
-- "revise" means a voice commented on the question last and has not answered it.
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,viewed,deleted,bookmark,accepted,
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
DELETE FROM search;
INSERT INTO search SELECT * FROM documents;
PRAGMA user_version=5;
