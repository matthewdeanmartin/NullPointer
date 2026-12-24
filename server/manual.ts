import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { keywords } from "../contracts/query.ts";

/** What voices in Meta can read about NullPointer itself. */
const root = fileURLToPath(new URL("..", import.meta.url));
interface Section {
  name: string;
  text: string;
}
let sections: Section[] | undefined;
export function manual(): Section[] {
  return (sections ??= ["README.md", "docs/guide.md", "SECURITY.md"]
    .filter((f) => existsSync(join(root, f)))
    .flatMap((f) =>
      readFileSync(join(root, f), "utf8")
        .split(/^(?=#{1,3} )/m)
        .filter((t) => t.startsWith("#"))
        .map((text) => ({
          name: text.replace(/^#+ (.*)[\s\S]*$/, "$1"),
          text: text.trim(),
        })),
    ));
}
/** The parts that share the most words with a question. */
export function relevant(text: string, count = 3) {
  const words = keywords(text);
  return manual()
    .map((s) => ({
      s,
      score: words.filter((w) => s.text.toLowerCase().includes(w)).length,
    }))
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score || a.s.text.length - b.s.text.length)
    .slice(0, count)
    .map((r) => r.s);
}

/** Only a clone has source to read. The installed app does not. */
export const cloned = () => existsSync(join(root, ".git"));
let tracked: Set<string> | undefined;
/**
 * Files that git tracks, and nothing else: no ignored files, no keys, nothing
 * above the folder. Everything here is public on GitHub anyway.
 */
export function sourceFiles() {
  if (!cloned()) return new Set<string>();
  try {
    tracked ??= new Set(
      execFileSync("git", ["ls-files"], {
        ...{ cwd: root, encoding: "utf8", windowsHide: true },
      })
        .split("\n")
        .filter((f) =>
          /\.(ts|js|json|html|scss|css|sql|md|rs|toml|yml|txt)$/.test(f),
        )
        .filter((f) => f !== "package-lock.json"),
    );
  } catch {
    tracked = new Set();
  }
  return tracked;
}
export function readSource(path: string) {
  if (!sourceFiles().has(path)) return undefined;
  const file = realpathSync(join(root, path));
  // A tracked link could still point somewhere else.
  if (relative(realpathSync(root), file).split(sep)[0] === "..")
    return undefined;
  return statSync(file).size < 400_000 ? readFileSync(file, "utf8") : undefined;
}
export function searchSource(text: string) {
  const hits: string[] = [];
  const wanted = text.toLowerCase();
  for (const path of sourceFiles()) {
    const lines = readSource(path)?.split("\n") ?? [];
    for (const [i, line] of lines.entries())
      if (line.toLowerCase().includes(wanted)) {
        hits.push(`${path}:${i + 1}: ${line.trim().slice(0, 160)}`);
        if (hits.length >= 40) return hits;
      }
  }
  return hits;
}
