CREATE TABLE questions(
 id TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0, draft TEXT NOT NULL CHECK(json_valid(draft)),
 updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, viewed TEXT, bookmark INTEGER NOT NULL DEFAULT 0,
 accepted TEXT, FOREIGN KEY(id,accepted) REFERENCES posts(q,id)
);
CREATE TABLE revisions(
 q TEXT REFERENCES questions ON DELETE CASCADE, version INTEGER, content TEXT NOT NULL,
 created TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(q,version)
);
CREATE TABLE tags(tag TEXT PRIMARY KEY);
CREATE TABLE labels(q TEXT REFERENCES questions ON DELETE CASCADE, tag TEXT REFERENCES tags, PRIMARY KEY(q,tag));
CREATE TABLE links(q TEXT REFERENCES questions, target TEXT REFERENCES questions, CHECK(q<>target),PRIMARY KEY(q,target));
CREATE TABLE runs(
 key TEXT PRIMARY KEY, q TEXT, version INTEGER, purpose TEXT NOT NULL, spec TEXT NOT NULL,
 state TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP, finished TEXT, usage TEXT, result TEXT,
 retry TEXT REFERENCES runs, FOREIGN KEY(q,version) REFERENCES revisions
);
CREATE INDEX by_revision ON runs(q,version,purpose);
CREATE TABLE reviews(run TEXT PRIMARY KEY REFERENCES runs, rubric TEXT NOT NULL, approved INTEGER NOT NULL, feedback TEXT NOT NULL, rewrite TEXT);
CREATE TABLE evaluations(run TEXT PRIMARY KEY REFERENCES runs, rubric TEXT NOT NULL, candidates TEXT NOT NULL, assessment TEXT NOT NULL);
CREATE TABLE posts(
 id TEXT PRIMARY KEY, q TEXT, version INTEGER, type TEXT CHECK(type IN ('answer','comment')),
 parent TEXT, author TEXT NOT NULL, run TEXT UNIQUE REFERENCES runs, body TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(q,id), FOREIGN KEY(q,version) REFERENCES revisions, FOREIGN KEY(q,parent) REFERENCES posts(q,id)
);
CREATE TABLE edits(post TEXT REFERENCES posts, body TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE outcomes(
 q TEXT, answer TEXT, result TEXT CHECK(result IN ('worked','partial','failed')), environment TEXT, note TEXT,
 created TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(q,answer) REFERENCES posts(q,id)
);
CREATE TABLE publications(q TEXT PRIMARY KEY REFERENCES questions, slug TEXT UNIQUE NOT NULL, base TEXT NOT NULL, copy TEXT);
CREATE TABLE exports(q TEXT REFERENCES questions, version INTEGER, selected TEXT, base TEXT, slug TEXT, copy TEXT, digest TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(q,version) REFERENCES revisions);
CREATE VIRTUAL TABLE search USING fts5(q UNINDEXED, post UNINDEXED, title, body, tags, tokenize='unicode61 remove_diacritics 2');
CREATE VIEW documents AS
 SELECT id q,NULL post,json_extract(draft,'$.title') title,json_extract(draft,'$.body') body,
 (SELECT group_concat(tag,' ') FROM labels WHERE q=questions.id) tags FROM questions
 UNION ALL SELECT q,id,'',body,'' FROM posts WHERE type='answer'
 UNION ALL SELECT q,answer,'',environment||' '||note,'' FROM outcomes;
CREATE VIEW summaries AS
 SELECT id,draft,version,updated,bookmark,accepted,
 coalesce((SELECT CASE WHEN approved=1 THEN 'approved' ELSE 'revise' END FROM runs JOIN reviews ON runs.key=reviews.run
 WHERE runs.q=questions.id AND runs.version=questions.version ORDER BY runs.rowid DESC LIMIT 1),'draft') status,
 EXISTS(SELECT 1 FROM outcomes o WHERE o.q=questions.id AND result='worked' AND rowid=(SELECT max(rowid) FROM outcomes WHERE answer=o.answer)) verified,
 EXISTS(SELECT 1 FROM publications WHERE q=questions.id AND copy IS NOT NULL) published,
 (SELECT count(*) FROM posts WHERE q=questions.id AND type='answer') count
 FROM questions;
PRAGMA user_version=1;
