-- Each reply is read or not by itself. The old mark said "everything up to here".
ALTER TABLE posts ADD COLUMN seen INTEGER NOT NULL DEFAULT 0 CHECK(seen IN (0,1));
UPDATE posts SET seen=1 WHERE rowid<=(SELECT inbox_read FROM preferences);
CREATE INDEX posts_unseen ON posts(q) WHERE seen=0 AND run IS NOT NULL;
PRAGMA user_version=13;
