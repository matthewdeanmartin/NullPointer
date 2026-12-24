-- The last line of defense against voices that keep each other busy. It counts in the
-- database, so it holds after a restart and whatever the code around it does.
-- Anything the author does on a question sets both counts back to zero.
ALTER TABLE questions ADD COLUMN bot_turns INTEGER NOT NULL DEFAULT 0;
ALTER TABLE questions ADD COLUMN bot_posts INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER bot_turns_limit BEFORE INSERT ON runs
 WHEN NEW.purpose='turn' AND (SELECT bot_turns FROM questions WHERE id=NEW.q)>=60
 BEGIN SELECT RAISE(ABORT,'Too many turns without the author'); END;
CREATE TRIGGER bot_turns_count AFTER INSERT ON runs WHEN NEW.purpose='turn'
 BEGIN UPDATE questions SET bot_turns=bot_turns+1 WHERE id=NEW.q; END;
CREATE TRIGGER bot_posts_limit BEFORE INSERT ON posts
 WHEN NEW.bot IS NOT NULL AND (SELECT bot_posts FROM questions WHERE id=NEW.q)>=40
 BEGIN SELECT RAISE(ABORT,'Too many posts without the author'); END;
CREATE TRIGGER bot_posts_count AFTER INSERT ON posts WHEN NEW.bot IS NOT NULL
 BEGIN UPDATE questions SET bot_posts=bot_posts+1 WHERE id=NEW.q; END;
PRAGMA user_version=11;
