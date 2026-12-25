import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Builds the desktop app. macOS gets a local .app only, never an installer.
 * Run npm run build first.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts: string[]) => join(root, ...parts);
const engine = at("src-tauri/engine");
const files = join(engine, "files");

/** The Node.js inside the app. Hashes are from nodejs.org's SHASUMS256.txt. */
const node = {
  version: readFileSync(at(".node-version"), "utf8").trim(),
  for: "26.15.1",
  license: "1566d3e45ef9276ddbf693d9eb7e4fa60d25261c13f9feebb800158294d88cc8",
  "win32-x64": {
    file: "win-x64/node.exe",
    hash: "b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e",
    triple: "x86_64-pc-windows-msvc.exe",
  },
  "linux-x64": {
    file: "node-v26.15.1-linux-x64.tar.xz",
    hash: "382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae",
    triple: "x86_64-unknown-linux-gnu",
  },
  "darwin-arm64": {
    file: "node-v26.15.1-darwin-arm64.tar.gz",
    hash: "61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515",
    triple: "aarch64-apple-darwin",
  },
};
async function download(url: string, hash: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`${url}: ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(data).digest("hex");
  if (actual !== hash) throw Error(`${url} has hash ${actual}, not ${hash}`);
  return data;
}
async function runtime() {
  if (node.version !== node.for)
    throw Error("Update the Node.js hashes in desktop/build.ts.");
  const platform = `${process.platform}-${process.arch}`;
  const target =
    platform === "darwin-arm64" ||
    platform === "linux-x64" ||
    platform === "win32-x64"
      ? node[platform]
      : undefined;
  if (!target)
    throw Error(
      "The desktop app needs x64 Node on Windows or Linux, or arm64 Node on Apple Silicon.",
    );
  const program = join(engine, "nullpointer-engine-" + target.triple);
  const stamp = join(engine, "node.sha256");
  const license = join(files, "licenses", "node.txt");
  mkdirSync(join(files, "licenses"), { recursive: true });
  writeFileSync(
    license,
    await download(
      `https://raw.githubusercontent.com/nodejs/node/v${node.version}/LICENSE`,
      node.license,
    ),
  );
  if (
    existsSync(program) &&
    existsSync(stamp) &&
    readFileSync(stamp, "utf8") === target.hash
  )
    return;
  const data = await download(
    `https://nodejs.org/dist/v${node.version}/${target.file}`,
    target.hash,
  );
  if (target.file.endsWith(".exe")) writeFileSync(program, data);
  else {
    const folder = mkdtempSync(join(tmpdir(), "np-node-"));
    try {
      writeFileSync(join(folder, target.file), data);
      const inside = target.file.replace(/\.tar\.(gz|xz)$/, "/bin/node");
      execFileSync(
        "tar",
        [target.file.endsWith(".gz") ? "-xzf" : "-xJf", target.file, inside],
        { cwd: folder },
      );
      cpSync(join(folder, inside), program);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
  chmodSync(program, 0o755);
  writeFileSync(stamp, target.hash);
}
async function server() {
  const out = join(files, "server");
  const result = await build({
    entryPoints: [at("server/desktop.ts"), at("server/render.ts")],
    outdir: out,
    outExtension: { ".js": ".mjs" },
    ...{ bundle: true, format: "esm", platform: "node", target: "node26" },
    external: ["@napi-rs/keyring"],
    // In one file, every "am I the main program?" would say yes and run.
    define: { "import.meta.main": "false" },
    // Some packages still call require().
    banner: {
      js: 'import { createRequire as nodeRequire } from "node:module"; const require = nodeRequire(import.meta.url);',
    },
    metafile: true,
    legalComments: "none",
    logLevel: "warning",
  });
  for (const f of readdirSync(at("server")).filter((f) => f.endsWith(".sql")))
    cpSync(at("server", f), join(out, f));
  // The key store is compiled code, so it travels as it was installed.
  const packages = at("node_modules/@napi-rs");
  for (const name of readdirSync(packages).filter((n) => /^keyring/.test(n)))
    cpSync(join(packages, name), join(out, "node_modules/@napi-rs", name), {
      recursive: true,
    });
  cpSync(at("theme"), join(files, "theme"), { recursive: true });
  cpSync(at("theme-pages.yml"), join(files, "theme-pages.yml"));
  // Voices in Meta read these.
  for (const f of ["README.md", "SECURITY.md", "docs/guide.md"])
    cpSync(at(f), join(files, f));
  notices([
    ...new Set(
      Object.keys(result.metafile.inputs).flatMap(
        (f) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(f)?.[0] ?? [],
      ),
    ),
    "node_modules/@napi-rs/keyring",
  ]);
}
/** Licence texts for everything compiled into the engine and the pages. */
function notices(engineParts: string[]) {
  const pages = Object.keys(
    JSON.parse(readFileSync(at("client/package.json"), "utf8")).dependencies,
  ).map((name) => "node_modules/" + name);
  const text = [...new Set([...engineParts, ...pages])].sort().map((folder) => {
    const about = JSON.parse(readFileSync(at(folder, "package.json"), "utf8"));
    const file = readdirSync(at(folder)).find((f) => /^licen[cs]e/i.test(f));
    return `${about.name} ${about.version} (${about.license})\n\n${
      file ? readFileSync(at(folder, file), "utf8").trim() : ""
    }`;
  });
  writeFileSync(
    join(files, "licenses", "packages.txt"),
    text.join("\n\n" + "=".repeat(72) + "\n\n") + "\n",
  );
}

if (!existsSync(at("dist/client/browser/index.html")))
  throw Error("Run npm run build first.");
rmSync(files, { recursive: true, force: true });
await runtime();
await server();
// Cargo checks need these resources, but no installer or window.
if (process.argv.includes("--prepare")) process.exit(0);
const tauri = createRequire(import.meta.url).resolve(
  "@tauri-apps/cli/tauri.js",
);
const packaging = process.argv.includes("--package");
execFileSync(
  process.execPath,
  [
    ...[tauri, "build"],
    ...(packaging ? [] : ["--debug"]),
    ...(process.platform === "darwin"
      ? ["--bundles", "app", "--no-sign", "--no-binary-patching"]
      : packaging
        ? []
        : ["--no-bundle"]),
    ...["--", "--locked"],
  ],
  { cwd: root, stdio: "inherit" },
);
const { version } = JSON.parse(
  readFileSync(at("src-tauri/tauri.conf.json"), "utf8"),
);
console.log("Built NullPointer", version);
