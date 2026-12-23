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
for (const name of readdirSync(join(root, "product"))) {
  const from = join(root, "product", name);
  if (name.endsWith(".html"))
    writeFileSync(
      join(out, name),
      readFileSync(from, "utf8").replaceAll("{{BASE}}", base),
    );
  else if (/\.(css|png)$/.test(name)) cpSync(from, join(out, name));
}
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
