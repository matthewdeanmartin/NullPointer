import { readFileSync } from "node:fs";
import { buildSite } from "./site.ts";
const item = JSON.parse(
  readFileSync(new URL("../fixtures/demo.json", import.meta.url), "utf8"),
)["slow-loop"];
for (const n of [1000, 10000]) {
  const pages = Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      "sample-" + i,
      { ...item, title: item.title + " " + i },
    ]),
  );
  const start = performance.now();
  const files = buildSite(pages, "https://example.github.io/sample/");
  console.log({
    questions: n,
    seconds: (performance.now() - start) / 1000,
    bytes: Object.values(files).reduce(
      (sum, file) => sum + Buffer.byteLength(file),
      0,
    ),
    searchBytes: Buffer.byteLength(files["index.json"] ?? ""),
    homeBytes: Buffer.byteLength(files["index.html"] ?? ""),
    nodePeakKiB: process.resourceUsage().maxRSS,
  });
}
