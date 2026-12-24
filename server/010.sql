-- What the other tables do not date, or overwrite. The timeline adds these to the rest.
CREATE TABLE events(
 q TEXT NOT NULL REFERENCES questions ON DELETE CASCADE, kind TEXT NOT NULL, who TEXT, post TEXT,
 detail TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX events_by_question ON events(q);
INSERT INTO events(q,kind,who,created) SELECT q,'passed',author,created FROM upvotes;
INSERT INTO events(q,kind,who,detail,created) SELECT q,CASE WHEN reason IS NULL THEN 'openVote' ELSE 'closeVote' END,author,coalesce(reason,''),created FROM close_votes;
INSERT INTO events(q,kind,who,post,detail,created) SELECT q,'peer',author,answer,CASE vote WHEN 1 THEN '▲' WHEN -1 THEN '▼' ELSE '·' END,created FROM peer_reviews;
INSERT INTO events(q,kind,post,created) SELECT q,'delete',id,deleted FROM posts WHERE deleted IS NOT NULL;
INSERT INTO events(q,kind,created) SELECT id,'delete',deleted FROM questions WHERE deleted IS NOT NULL;
PRAGMA user_version=10;
