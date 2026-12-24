import { createServer, type Server } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { X509Certificate } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { Hub } from "../contracts/index.ts";
import { announce } from "./mdns.ts";

/**
 * Lets other computers on the home network use this NullPointer. It is a
 * listener of its own, so everything that arrives here has to be paired.
 */
const schema = z.strictObject({
  /** A network by its name, such as Wi-Fi, since its address can change. */
  network: z.string().min(1).max(200),
  port: z.int().min(1).max(65535),
  /** The port in the address people type. Differs behind a proxy. */
  shown: z.int().min(1).max(65535),
});
export type HubSettings = z.infer<typeof schema>;
/** Not a real network. The hub listens here for a proxy on this computer. */
export const proxied = "proxy";
const file = (dir: string) => join(dir, "hub.json");
export const readHub = (dir: string): HubSettings | undefined =>
  existsSync(file(dir))
    ? schema.parse(JSON.parse(readFileSync(file(dir), "utf8")))
    : undefined;
export const writeHub = (dir: string, settings?: HubSettings) =>
  settings
    ? writeFileSync(file(dir), JSON.stringify(schema.parse(settings)))
    : rmSync(file(dir), { force: true });
export const hubHost = (name: string, { shown }: HubSettings) =>
  name + (shown === 443 ? "" : ":" + shown);

/** Switches that virtual machines and containers use inside this computer. */
const virtual = /^(vEthernet|docker|br-|veth|virbr)/i;
/** Home networks this computer is on. A VPN has a network of one address. */
export const networks = (all = networkInterfaces()) =>
  Object.entries(all).flatMap(([name, list]) =>
    (list ?? [])
      .filter(
        (a) =>
          a.family === "IPv4" &&
          !a.internal &&
          !virtual.test(name) &&
          a.netmask !== "255.255.255.255" &&
          /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
      )
      .map(({ address }) => ({ name, address })),
  );
export const addressOf = ({ network }: HubSettings) =>
  network === proxied
    ? "127.0.0.1"
    : networks().find((n) => n.name === network)?.address;

/**
 * The public certificate that signed this one, wherever mkcert keeps it. The
 * private half lies beside it, and nothing here reads that.
 */
export function authority(cert: Buffer) {
  const leaf = new X509Certificate(cert);
  for (const folder of [
    process.env["CAROOT"],
    process.env["LOCALAPPDATA"] && join(process.env["LOCALAPPDATA"], "mkcert"),
    join(homedir(), ".local/share/mkcert"),
    join(homedir(), "Library/Application Support/mkcert"),
  ]) {
    const path = folder && join(folder, "rootCA.pem");
    if (!path || !existsSync(path)) continue;
    const root = new X509Certificate(readFileSync(path));
    // Written out again, so only the certificate itself can ever leave.
    if (root.ca && leaf.verify(root.publicKey))
      return {
        pem: root.toString(),
        sha256: root.fingerprint256,
        sha1: root.fingerprint.replaceAll(":", ""),
      };
  }
  return undefined;
}
export type Authority = ReturnType<typeof authority>;

const reasons: Record<string, string> = {
  EADDRINUSE: "Another program uses this port.",
  EACCES: "The system does not allow this port.",
};
/** Keeps listening while Wi-Fi comes and goes and addresses change. */
export function hub(
  settings: HubSettings,
  host: string,
  tls: { cert?: Buffer; key?: Buffer },
  answer: (req: IncomingMessage, res: ServerResponse) => void,
  { every = 20_000, trust = undefined as Authority, names = 5353 } = {},
) {
  let voice: ReturnType<typeof announce> | undefined;
  let server: Server | undefined;
  let address: string | undefined;
  let problem = "";
  let closed = false;
  const over = () => closed;
  const stop = () => {
    voice?.close();
    voice = undefined;
    server?.closeAllConnections();
    server?.close();
    server = undefined;
    address = undefined;
  };
  async function look() {
    const wanted = addressOf(settings);
    if (over() || (server && wanted === address)) return;
    stop();
    if (!wanted) {
      problem = "This computer is not on that network now.";
      return;
    }
    const next = createServer(tls, answer);
    // A home has few computers. This only bounds what a broken one can do.
    next.maxConnections = 200;
    problem = await new Promise<string>((done) => {
      next.once("error", (e: NodeJS.ErrnoException) =>
        done(reasons[e.code ?? ""] ?? "It could not start."),
      );
      next.listen(settings.port, wanted, () => done(""));
    });
    if (problem) return;
    next.on("error", stop);
    // It may have been closed while this one was starting.
    if (over()) {
      next.close();
      return;
    }
    server = next;
    address = wanted;
    // A proxy listens for the others, so its network is the one to announce.
    const [only, ...more] = networks();
    const seen =
      settings.network !== proxied ? wanted : more.length ? "" : only?.address;
    if (seen && names) voice = announce(host.replace(/:.*/, ""), seen, names);
    await voice?.ready;
  }
  const timer = setInterval(() => void look(), every);
  timer.unref();
  return {
    ready: look(),
    state: (): Hub => ({
      ...{ url: `https://${host}/`, address: address ?? "", problem },
      announced: !!voice?.up(),
      ...(trust && { trust: { sha256: trust.sha256, sha1: trust.sha1 } }),
    }),
    /** The port it really got, for tests. */
    port: () => (server?.address() as { port: number } | null)?.port,
    close() {
      closed = true;
      clearInterval(timer);
      stop();
    },
  };
}
