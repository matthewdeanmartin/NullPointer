import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The commit being built, with a + if files differ from it. Empty without git. */
export function commit() {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    return (
      git("rev-parse", "--short=10", "HEAD") +
      (git("status", "--porcelain") ? "+" : "")
    );
  } catch {
    return "";
  }
}
