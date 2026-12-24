import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite, writeFiles } from "./site.ts";

/**
 * Builds the project's public site in dist/pages: the product page, the real
 * app with an in-browser backend, and a sample of a published archive.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "dist/pages");
const base = (
  process.env["PAGES_BASE"] ||
  "https://matthewdeanmartin.github.io/NullPointer/"
).replace(/\/*$/, "/");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const credits = JSON.parse(
  readFileSync(join(root, "product/credits.json"), "utf8"),
) as {
  humans: { name: string; url: string; role: string }[];
  sessions: { date: string; model: string; tool: string; line: string }[];
};
const safe = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
    ...({ dateStyle: "long", timeZone: "UTC" } as const),
  });
const blanks: Record<string, string> = {
  BASE: base,
  HUMANS: credits.humans
    .map(
      (h) =>
        `<p class="h-card"><a class="p-name u-url" rel="author" href="${safe(h.url)}">${safe(h.name)}</a><br><span class="p-role">${safe(h.role)}</span></p>`,
    )
    .join("\n"),
  SESSIONS: credits.sessions
    .map(
      (s) =>
        `<li class="h-entry"><h3 class="p-author h-card">${safe(s.model)}</h3><p><small>${safe(s.tool)} · <time class="dt-published" datetime="${safe(s.date)}">${day(s.date)}</time></small></p><p class="p-name p-content">${safe(s.line)}</p></li>`,
    )
    .join("\n"),
};
writeFileSync(
  join(out, "humans.txt"),
  [
    "/* TEAM */",
    ...credits.humans.map((h) => `${h.name}: ${h.role}\n${h.url}`),
    "\n/* MODELS */",
    ...credits.sessions.map((s) => `${s.model} (${s.tool}, ${s.date})`),
    "\n/* SITE */",
    `Credits: ${base}ai/\nColophon: ${base}colophon/\n`,
  ].join("\n"),
);
for (const name of readdirSync(join(root, "product"))) {
  const from = join(root, "product", name);
  if (name.endsWith(".html")) {
    // ai.html is served as /ai/, so its address outlives the way it is made.
    const page = ["index.html", "404.html"].includes(name)
      ? name
      : name.replace(".html", "/index.html");
    mkdirSync(join(out, page, ".."), { recursive: true });
    writeFileSync(
      join(out, page),
      readFileSync(from, "utf8").replace(
        /\{\{(\w+)\}\}/g,
        (all, key: string) => blanks[key] ?? all,
      ),
    );
  } else if (name.endsWith(".txt"))
    writeFileSync(
      join(out, name),
      readFileSync(from, "utf8").replaceAll("{{BASE}}", base),
    );
  else if (/\.(css|png)$/.test(name)) cpSync(from, join(out, name));
}
// The same words people read, in one file, with links that work from anywhere.
const source = "https://github.com/matthewdeanmartin/NullPointer/blob/main/";
writeFileSync(
  join(out, "llms-full.txt"),
  ["README.md", "docs/guide.md", "SECURITY.md"]
    .map((name) =>
      readFileSync(join(root, name), "utf8")
        .trim()
        .replace(
          /\]\((?!https?:)([^)\s]+)\)/g,
          (_, to: string) => `](${new URL(to, source + name).href})`,
        ),
    )
    .join("\n\n---\n\n") + "\n",
);
const fixtures = JSON.parse(
  readFileSync(join(root, "fixtures/demo.json"), "utf8"),
);
writeFiles(join(out, "archive"), buildSite(fixtures, base + "archive/", true));
const ng = createRequire(import.meta.url).resolve("@angular/cli/bin/ng.js");
execFileSync(
  process.execPath,
  [
    ...[ng, "build", "--configuration", "demo"],
    ...["--base-href", new URL(base).pathname + "demo/"],
  ],
  { cwd: root, stdio: "inherit" },
);
cpSync(join(root, "dist/demo-app/browser"), join(out, "demo"), {
  recursive: true,
});
console.log("Built", out, "for", base);
