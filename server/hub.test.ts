import { afterEach, beforeEach, expect, it, vi } from "vitest";
import fc from "fast-check";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { api } from "./api.ts";
import { hub, hubHost, networks, proxied, readHub, writeHub } from "./hub.ts";
import { firewall } from "./local.ts";
import { announcement, asks } from "./mdns.ts";
import { trustPath } from "../contracts/connect.ts";
import { cookieName, pairing } from "./pairing.ts";

const name = "nullpointer.test";
const known = {
  announced: true,
  trust: { sha256: "AB:CD:EF:01:23:45:67:89:FF", sha1: "AA" },
};
/** Quiet, so tests say nothing on a real network. */
const quick = { every: 20, names: 0 };
let dir: string;
let ctx: Awaited<ReturnType<typeof api>>;
/** Stands in for the hub's listener. TLS changes nothing about who gets in. */
let door: Server;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "np-hub-"));
  ctx = await api(dir, 4317, {
    ...{ serve: false, offline: true },
    hub: {
      host: name,
      state: () => ({
        url: "https://" + name,
        address: "x",
        problem: "",
        ...known,
      }),
      trust: "PUBLIC CERTIFICATE",
    },
  });
  await ctx.app.ready();
  door = createServer((req, res) => {
    ctx.outside.add(req);
    ctx.app.routing(req, res);
  });
  await new Promise<void>((done) => door.listen(0, "127.0.0.1", done));
});
afterEach(async () => {
  door.close();
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true });
});
interface Ask {
  cookie?: string;
  form?: string;
  json?: object;
}
interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}
/** From another computer. */
const visit = (
  path: string,
  { cookie = "", form = "", json }: Ask = {},
  headers: Record<string, string> = {},
) =>
  new Promise<Reply>((done, fail) => {
    const body = form || (json ? JSON.stringify(json) : "");
    const req = request(
      {
        ...{ host: "127.0.0.1", port: (door.address() as AddressInfo).port },
        ...{ path, method: body ? "POST" : "GET", agent: false },
        headers: {
          ...{ host: name, "x-nullpointer": ctx.session, cookie },
          "content-type": form
            ? "application/x-www-form-urlencoded"
            : "application/json",
          ...headers,
        },
      },
      (res) => {
        let text = "";
        res.on("data", (part) => (text += part));
        res.on("end", () =>
          done({
            ...{ status: res.statusCode!, headers: res.headers, body: text },
          }),
        );
      },
    );
    req.on("error", fail);
    req.end(body);
  });
/** On the computer itself. */
async function here(url: string, payload?: object, status = 200) {
  const res = await ctx.app.inject({
    method: payload ? "POST" : "GET",
    url: "/api/" + url,
    headers: { host: ctx.host, "x-nullpointer": ctx.session },
    payload,
  });
  expect(res.statusCode).toBe(status);
  return res.json();
}
async function paired() {
  const { code } = await here("devices/code", {});
  const res = await visit("/pair", {
    // As someone would type it.
    form: `code=${code.toLowerCase().replace("-", " ")}&name=Laptop`,
  });
  expect([res.status, res.headers["location"]]).toEqual([303, "/"]);
  const [set] = res.headers["set-cookie"] as string[];
  for (const part of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"])
    expect(set).toContain("; " + part);
  return set!.split(";")[0]!;
}

it("gives a stranger the pairing page and nothing else", async () => {
  // Even with the right session value.
  for (const path of [
    ...["/api/session", "/api/account", "/api/archive", "/api/settings"],
    ...["/api/inbox", "/api/devices", "/rest/v1/questions", "/", "/x"],
    "/images/00000000-0000-4000-8000-000000000000",
  ])
    expect([path, (await visit(path)).status]).toEqual([path, 401]);
  for (const path of ["/api/new", "/api/settings", "/mcp", "/graphql"])
    expect((await visit(path, { json: {} })).status).toBe(401);
  for (const cookie of [
    cookieName + "=",
    cookieName + "=" + "a".repeat(64),
    "other=" + "a".repeat(64),
  ])
    expect((await visit("/api/account", { cookie })).status).toBe(401);
  const page = await visit("/q/1", {}, { accept: "text/html" });
  expect([page.status, page.headers["location"]]).toEqual([303, "/pair"]);
  const door = (await visit("/pair")).body;
  expect(door).toContain("Pair this browser");
  // Enough to start trusting it, and to notice someone in between.
  expect(door).toContain("ABCD EF01 2345 6789");
  expect(door).toContain("Import-Certificate");
  expect(door).not.toContain("<script");
  const file = await visit(trustPath);
  expect([file.status, file.body]).toEqual([200, "PUBLIC CERTIFICATE"]);
  expect(file.headers["content-type"]).toBe("application/x-x509-ca-cert");
  const es = await visit("/pair", {}, { "accept-language": "es-MX" });
  expect(es.body).toContain("Vincula este navegador");
});
it("opens the Mac pairing steps in the browser's language", async () => {
  const agent =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
  for (const [lang, name] of [
    ["en-US", "Keychain Access"],
    ["es-MX", "Acceso a Llaveros"],
  ] as const) {
    const { body } = await visit(
      "/pair",
      {},
      { "user-agent": agent, "accept-language": lang },
    );
    const active = body.split("<details open>")[1]?.split("</details>")[0];
    expect(active).toContain("<summary>macOS</summary>");
    expect(active).toContain(name);
    expect(active).not.toContain("PowerShell");
    expect(active).not.toContain("Linux");
  }
});
it("lets a paired browser work until it is revoked", async () => {
  const cookie = await paired();
  const session = await visit(
    "/api/session",
    { cookie },
    { "x-nullpointer": "start" },
  );
  expect(JSON.parse(session.body)).toMatchObject({ outside: true });
  expect((await here("session", undefined, 403)).error).toBe(403);
  expect((await visit("/api/account", { cookie })).status).toBe(200);
  const { devices } = await here("devices");
  expect(devices).toMatchObject([{ name: "Laptop", used: expect.any(String) }]);
  // Nothing in the database opens the door.
  const kept = JSON.stringify(ctx.s.all("SELECT * FROM devices"));
  expect(kept).not.toContain(cookie.split("=")[1]);
  await here("devices/revoke", { id: devices[0].id });
  expect((await visit("/api/account", { cookie })).status).toBe(401);
});
it("keeps some things to the computer itself", async () => {
  const cookie = await paired();
  for (const path of [
    ...["/mcp", "/api/shutdown", "/api/restart", "/api/cli/login"],
    ...["/api/cli/cancel", "/api/devices/code", "/api/devices/revoke"],
  ])
    expect([path, (await visit(path, { cookie, json: {} })).status]).toEqual([
      ...[path, 403],
    ]);
  expect((await visit("/api/devices", { cookie })).status).toBe(403);
  // This one would choose a program to run here.
  const paths = { claude: "C:\\evil.exe" };
  const set = await visit("/api/settings", { cookie, json: { paths } });
  expect(set.status).toBe(403);
  const about = { about: "Fine" };
  expect((await visit("/api/settings", { cookie, json: about })).status).toBe(
    200,
  );
});
it("checks names and origins there too", async () => {
  const cookie = await paired();
  const from = async (headers: Record<string, string>) =>
    (await visit("/api/account", { cookie }, headers)).status;
  expect(await from({ origin: "https://" + name })).toBe(200);
  expect(await from({ origin: "https://evil.test" })).toBe(403);
  expect(await from({ host: "evil.test" })).toBe(403);
  expect(await from({ "x-nullpointer": "guess" })).toBe(403);
});
it("does not let a proxy pass for this computer", async () => {
  for (const header of ["x-forwarded-for", "forwarded"]) {
    const res = await ctx.app.inject({
      url: "/api/account",
      headers: {
        ...{ host: ctx.host, "x-nullpointer": ctx.session },
        [header]: "192.168.1.9",
      },
    });
    expect(res.statusCode).toBe(403);
  }
});
it("takes a code once, for five minutes and five tries", () => {
  let time = 0;
  const p = pairing(ctx.s, () => time);
  expect(p.pair("", "x")).toBeUndefined();
  const { code } = p.code();
  expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(p.pair(code, "First")).toMatch(/^[0-9a-f]{64}$/);
  expect(p.pair(code, "Again")).toBeUndefined();
  const late = p.code().code;
  time += 5 * 60_000 + 1;
  expect(p.pair(late, "Late")).toBeUndefined();
  const guessed = p.code().code;
  for (let i = 0; i < 5; i++) expect(p.pair("WRONG", "x")).toBeUndefined();
  expect(p.pair(guessed, "Sixth")).toBeUndefined();
  const [old, fresh] = [p.code().code, p.code().code];
  expect(p.pair(old, "Old")).toBeUndefined();
  expect(p.pair(fresh, "New")).toBeTruthy();
  expect(p.list().map((d) => d.name)).toEqual(["First", "New"]);
});
it("listens on the chosen network only, and comes back by itself", async () => {
  const settings = { network: proxied, port: 0, shown: 443 };
  const first = hub(settings, name, {}, () => {}, quick);
  await first.ready;
  expect(first.state()).toMatchObject({ address: "127.0.0.1", problem: "" });
  const port = first.port()!;
  const second = hub({ ...settings, port }, name, {}, () => {}, quick);
  await second.ready;
  expect(second.state().problem).toBe("Another program uses this port.");
  first.close();
  await vi.waitFor(() => expect(second.port()).toBe(port));
  expect(second.state().problem).toBe("");
  second.close();
  const gone = hub(
    { ...settings, network: "Nowhere" },
    name,
    {},
    () => {},
    quick,
  );
  await gone.ready;
  expect(gone.state().problem).toContain("not on that network");
  gone.close();
});
it("finds the home network and leaves a VPN out", () => {
  const at = (address: string, netmask = "255.255.255.0", internal = false) =>
    [{ address, netmask, internal, family: "IPv4" }] as never;
  expect(
    networks({
      "Wi-Fi": at("192.168.1.48"),
      VPN: at("10.142.62.234", "255.255.255.255"),
      Loopback: at("127.0.0.1", "255.0.0.0", true),
      Public: at("8.8.8.8"),
      "vEthernet (WSL (Hyper-V firewall))": at("172.26.80.1"),
    }),
  ).toEqual([{ name: "Wi-Fi", address: "192.168.1.48" }]);
});
it("remembers its settings and opens the firewall no wider than needed", () => {
  expect(readHub(dir)).toBeUndefined();
  const settings = { network: "Wi-Fi", port: 4343, shown: 4343 };
  writeHub(dir, settings);
  expect(readHub(dir)).toEqual(settings);
  expect(hubHost("a.local", settings)).toBe("a.local:4343");
  expect(hubHost("a.local", { ...settings, shown: 443 })).toBe("a.local");
  writeHub(dir);
  expect(readHub(dir)).toBeUndefined();
  const rule = firewall("C:\\it's\\node.exe", 443);
  for (const part of [
    ...["-RemoteAddress LocalSubnet", "-Profile Private", "-LocalPort 443"],
    "-Protocol UDP -LocalPort 5353",
    "-Program 'C:\\it''s\\node.exe'",
  ])
    expect(rule).toContain(part);
  expect(firewall("node.exe")).not.toContain("New-");
});

/** A question as a resolver would send it. */
function question(host: string, type = 1, flags = 0) {
  const labels = host
    .split(".")
    .map((l) => String.fromCharCode(l.length) + l)
    .join("");
  const head = Buffer.from([0, 7, flags, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
  const tail = Buffer.from([0, 0, type, 0, 1]);
  return Buffer.concat([head, Buffer.from(labels, "latin1"), tail]);
}
it("answers for its own name on the network and no other", () => {
  expect(asks(question("NullPointer.local"), "nullpointer.local")).toBe(true);
  expect(asks(question("nullpointer.local", 28), "nullpointer.local")).toBe(
    true,
  );
  for (const other of [
    question("kotodama.local"),
    question("x.nullpointer.local"),
    question("nullpointer.local", 16),
    // A reply, which would otherwise start an echo.
    question("nullpointer.local", 1, 0x84),
  ])
    expect(asks(other, "nullpointer.local")).toBe(false);
  const said = announcement("nullpointer.local", "192.168.1.48");
  expect(said.includes(Buffer.from([0, 4, 192, 168, 1, 48]))).toBe(true);
  expect(asks(said, "nullpointer.local")).toBe(false);
});
it("shrugs off broken packets, whatever is in them", () => {
  const good = question("nullpointer.local");
  for (let i = 0; i < good.length; i++) asks(good.subarray(0, i), "a.local");
  // A name that points at itself would never end.
  const loop = Buffer.concat([
    Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
    Buffer.from([0xc0, 12, 0, 1, 0, 1]),
  ]);
  expect(asks(loop, "a.local")).toBe(false);
  fc.assert(
    fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
      asks(Buffer.from(bytes), "a.local");
    }),
  );
});
