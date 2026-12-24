import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { commit } from "./commit.ts";

/** Builds the pages with the commit they came from. Takes ng build's options. */
export function buildPages(...options: string[]) {
  const ng = createRequire(import.meta.url).resolve("@angular/cli/bin/ng.js");
  execFileSync(
    process.execPath,
    [
      ...[ng, "build", ...options],
      ...["--define", "BUILD_COMMIT=" + JSON.stringify(commit())],
    ],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      stdio: "inherit",
    },
  );
}
if (import.meta.main) buildPages(...process.argv.slice(2));
