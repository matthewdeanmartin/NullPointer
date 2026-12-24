import { DatabaseSync } from "node:sqlite";
import { copyFileSync, constants, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { store, check } from "./store.ts";
const [source, dir] = process.argv.slice(2);
if (!source || !dir)
  throw new Error("Usage: npm run restore -- backup.sqlite new-profile");
const db = new DatabaseSync(resolve(source), { readOnly: true });
try {
  check(
    db.prepare("PRAGMA integrity_check").get()?.["integrity_check"] === "ok",
  );
  check(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(
      Number(db.prepare("PRAGMA user_version").get()?.["user_version"]),
    ),
  );
  check(db.prepare("PRAGMA foreign_key_check").all().length === 0);
  check(db.prepare("SELECT count(*) FROM questions").get());
} finally {
  db.close();
}
mkdirSync(resolve(dir), { mode: 0o700 });
copyFileSync(
  resolve(source),
  join(dir, "archive.sqlite"),
  constants.COPYFILE_EXCL,
);
const restored = store(dir);
try {
  restored.tx(() => restored.index());
  console.log(
    "Restored",
    restored.list("", false).length,
    "questions to",
    resolve(dir),
  );
} finally {
  restored.db.close();
}
