// The doctor's front door: npm run doctor. It uses no packages and no new
// syntax, so it still talks when Node.js is too old or nothing is installed.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import * as terminal from "node:console";
import process from "node:process";

const root = fileURLToPath(new URL("..", import.meta.url));
const wanted = readFileSync(join(root, ".node-version"), "utf8").trim();
const [major, minor] = process.versions.node.split(".").map(Number);
/** Keep in step with "engines" in package.json. */
const fits = major === 26 && minor >= 13;
const stop = (what, todo) => {
  terminal.log(`[Broken] ${what}\n  -> ${todo}`);
  process.exitCode = 1;
};
if (!fits)
  stop(
    `NullPointer needs Node.js 26.13.1 or a later 26. This is ${process.versions.node}.`,
    `Install Node.js ${wanted} from https://nodejs.org/, open a new terminal, and run npm ci.`,
  );
else if (!existsSync(join(root, "node_modules", "fastify")))
  stop("The packages are not installed.", `Run this in ${root}: npm ci`);
else {
  const { main } = await import("./checkup.ts");
  await main(process.argv.slice(2));
}
