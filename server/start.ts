import { spawn } from "node:child_process";
import { createServer, type Server } from "node:https";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { join } from "node:path";
import open from "open";
import { api } from "./api.ts";
import { authority, hub, hubHost, readHub } from "./hub.ts";
import { InUse, lock } from "./lock.ts";
import { profile } from "./profile.ts";
import { siteAddress, siteName, tlsFiles } from "./local.ts";

const service = process.argv.includes("--service");
const port = Number(process.env["PORT"] ?? 4317);
const dir = profile();
/** Exit code that asks the parent for a fresh start. */
const again = 75;
const quiet = service || Boolean(process.env["NO_OPEN"]);
const plain = "http://127.0.0.1:" + port;

/** The browser can only use the name once Windows knows it. */
const named = async () =>
  (await lookup(siteName).catch(() => undefined))?.address === siteAddress;

async function run() {
  if (
    !existsSync(new URL("../dist/client/browser/index.html", import.meta.url))
  )
    throw new Error("Run npm run build before starting NullPointer.");
  // Two servers on one profile would each mark the other's work interrupted.
  const running = await fetch(plain + "/api/session", {
    headers: { "x-nullpointer": "start" },
  }).then(
    (r) => r.ok,
    () => false,
  );
  if (running) {
    console.log("NullPointer is already running at", plain);
    if (!quiet) await open(plain);
    return;
  }
  const release = lock(dir);
  const { cert, key } = tlsFiles();
  const secure = port === 4317 && existsSync(cert) && existsSync(key);
  const wanted = secure ? readHub(dir) : undefined;
  const trust = wanted && authority(readFileSync(cert));
  const { app, outside } = await api(dir, port, {
    hub: wanted && {
      trust: trust?.pem,
      host: hubHost(siteName, wanted),
      state: () => others!.state(),
    },
    names: secure ? [siteName] : [],
    offline: Boolean(process.env["NULLPOINTER_OFFLINE"]),
    restart: service ? () => void (process.exitCode = again) : undefined,
  });
  let server: Server | undefined;
  const others =
    wanted &&
    hub(
      wanted,
      hubHost(siteName, wanted),
      { cert: readFileSync(cert), key: readFileSync(key) },
      (req, res) => {
        outside.add(req);
        app.routing(req, res);
      },
      { trust },
    );
  app.addHook("preClose", async () => {
    others?.close();
    server?.closeAllConnections();
    server?.close();
  });
  app.addHook("onClose", async () => release());
  await app.listen({ host: "127.0.0.1", port });
  let url = plain;
  if (secure) {
    const https = (server = createServer(
      { cert: readFileSync(cert), key: readFileSync(key) },
      (req, res) => app.routing(req, res),
    ));
    await new Promise<void>((done) => {
      https.once("error", (e) => {
        // The plain address still works, so carry on without the name.
        report(e);
        done();
      });
      https.listen(443, siteAddress, () => done());
    });
    if (https.listening && (await named())) url = `https://${siteName}/`;
  }
  console.log("NullPointer", url);
  process.once("SIGINT", () => void app.close());
  process.once("SIGTERM", () => void app.close());
  if (!quiet) await open(url);
}
/** A startup task has no window, so problems go to a file. */
function report(e: unknown) {
  console.error(e instanceof InUse ? e.message : e);
  console.error("To find out more, run: npm run doctor");
  if (service)
    appendFileSync(
      join(dir, "service.log"),
      `${new Date().toISOString()} ${e instanceof Error ? e.message : String(e)}\n`,
    );
}
/**
 * Windows ends everything a task started when the task ends, so the app cannot
 * start its own replacement. This parent stays and does it instead.
 */
function supervise() {
  const child = spawn(process.execPath, process.argv.slice(1), {
    env: { ...process.env, NULLPOINTER_CHILD: "1" },
    stdio: "ignore",
    windowsHide: true,
  });
  child.once("error", report);
  child.once("exit", (code) => {
    if (code === again) supervise();
    else process.exitCode = code ?? 1;
  });
}
if (service && !process.env["NULLPOINTER_CHILD"]) supervise();
else
  await run().catch((e: unknown) => {
    report(e);
    process.exitCode = 1;
  });
