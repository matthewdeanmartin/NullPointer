import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export class InUse extends Error {
  constructor() {
    super("NullPointer is already open with this profile.");
  }
}
/**
 * One program per profile: a second one would mark the first one's work as
 * interrupted. SQLite holds the lock, so it goes away even after a crash.
 */
export function lock(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "in-use.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout=1500; BEGIN EXCLUSIVE");
  } catch {
    db.close();
    throw new InUse();
  }
  return () => {
    if (db.isOpen) db.close();
  };
}
