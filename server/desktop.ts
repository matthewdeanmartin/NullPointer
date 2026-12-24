import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createInterface } from "node:readline";
import { api } from "./api.ts";
import { InUse, lock } from "./lock.ts";
import { profile } from "./profile.ts";

/**
 * The desktop app's engine. It has no web server: the window's requests arrive
 * as lines on stdin and the answers leave on stdout.
 */
interface Ask {
  id: number;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}
const say = (line: object) => process.stdout.write(JSON.stringify(line) + "\n");
// Anything printed by a library would corrupt the replies.
console.log = console.info = console.error;

const host = "nullpointer.desktop";
let tools: Server | undefined;
let address: Promise<string> | undefined;

async function run() {
  const release = lock(profile());
  const { app } = await api(profile(), 0, {
    host,
    serve: false,
    desktop: process.env["NULLPOINTER_VERSION"] || "development",
    // Claude Code and Codex can only reach their tools over HTTP. This opens
    // for the first turn that needs it, serves nothing else, and each turn has
    // its own short-lived token.
    site: () =>
      (address ??= new Promise((done, fail) => {
        tools = createServer((req, res) => {
          if (req.url !== "/mcp") {
            res.writeHead(404).end();
            return;
          }
          req.headers.host = host;
          app.routing(req, res);
        });
        tools.once("error", fail);
        tools.listen(0, "127.0.0.1", () =>
          done("http://127.0.0.1:" + (tools!.address() as AddressInfo).port),
        );
      })),
  });
  await app.ready();
  const input = createInterface({ input: process.stdin });
  input.on("line", (line) => {
    const { id, method, url, headers, body } = JSON.parse(line) as Ask;
    void app
      .inject({
        method: method as "GET",
        url,
        headers: { ...headers, host },
        payload: body ? Buffer.from(body, "base64") : undefined,
      })
      .then(
        (r) =>
          say({
            id,
            status: r.statusCode,
            headers: Object.fromEntries(
              Object.entries(r.headers).map(([k, v]) => [k, String(v)]),
            ),
            body: r.rawPayload.toString("base64"),
          }),
        () => say({ id, status: 500, headers: {}, body: "" }),
      );
  });
  // The window closed, or crashed. Either way there is nobody left to serve.
  input.on("close", () => {
    tools?.closeAllConnections();
    tools?.close();
    void app.close().finally(() => {
      release();
      process.exit(0);
    });
  });
  say({ ready: true });
}
await run().catch((e: unknown) => {
  console.error(e);
  say({
    failed:
      e instanceof InUse
        ? "in-use"
        : e instanceof Error
          ? e.message.slice(0, 300)
          : "unknown",
  });
  process.exit(1);
});
