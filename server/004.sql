ALTER TABLE questions ADD COLUMN deleted TEXT;
ALTER TABLE posts ADD COLUMN deleted TEXT;
ALTER TABLE posts ADD COLUMN vote INTEGER NOT NULL DEFAULT 0 CHECK(vote IN (-1,0,1));
CREATE TABLE synonyms(alias TEXT PRIMARY KEY, tag TEXT NOT NULL REFERENCES tags, CHECK(alias<>tag));
CREATE TABLE images(id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
DROP VIEW documents;
DROP VIEW summaries;
-- Deleted material leaves search at once and returns when restored.
CREATE VIEW documents AS
 SELECT id q,NULL post,json_extract(draft,'$.title') title,json_extract(draft,'$.body') body,
 (SELECT group_concat(tag,' ') FROM labels WHERE q=questions.id) tags FROM questions WHERE deleted IS NULL
 UNION ALL SELECT q,id,'',body,'' FROM posts WHERE type='answer' AND deleted IS NULL
 AND q IN (SELECT id FROM questions WHERE deleted IS NULL)
 UNION ALL SELECT o.q,answer,'',environment||' '||note,'' FROM outcomes o JOIN posts p ON p.id=o.answer
 WHERE p.deleted IS NULL AND o.q IN (SELECT id FROM questions WHERE deleted IS NULL);
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,viewed,deleted,bookmark,accepted,
 coalesce((SELECT min(created) FROM revisions WHERE q=questions.id),updated) created,
 coalesce((SELECT CASE WHEN approved=1 THEN 'approved' ELSE 'revise' END FROM runs JOIN reviews ON runs.key=reviews.run
 WHERE runs.q=questions.id AND runs.version=questions.version ORDER BY runs.rowid DESC LIMIT 1),'draft') status,
 EXISTS(SELECT 1 FROM outcomes o JOIN posts p ON p.id=o.answer WHERE o.q=questions.id AND p.deleted IS NULL AND result='worked'
 AND o.rowid=(SELECT max(rowid) FROM outcomes WHERE answer=o.answer)) verified,
 EXISTS(SELECT 1 FROM publications WHERE q=questions.id AND copy IS NOT NULL) published,
 (SELECT count(*) FROM posts WHERE q=questions.id AND type='answer' AND deleted IS NULL) count
 FROM questions;
-- Permanent deletion must also remove the words from the index pages.
INSERT INTO search(search,rank) VALUES('secure-delete',1);
PRAGMA user_version=4;
