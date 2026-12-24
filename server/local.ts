import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { X509Certificate } from "node:crypto";
import { fileURLToPath } from "node:url";
import { connect } from "node:net";
import browse from "open";
import { addressOf, networks, proxied, readHub, writeHub } from "./hub.ts";
import { profile } from "./profile.ts";

/**
 * Gives NullPointer a name, a trusted certificate and a place in Windows
 * startup: npm run local, local:status, local:restart and local:remove.
 * npm run local:hub lets other computers at home use it, after pairing.
 */
export const siteName = "nullpointer.local";
/** Its own loopback address, so port 443 does not clash with other local sites. */
export const siteAddress = "127.0.0.3";
export const tlsFiles = (dir = profile()) => ({
  cert: join(dir, "tls", "cert.pem"),
  key: join(dir, "tls", "key.pem"),
});
const task = "NullPointer";
const root = fileURLToPath(new URL("..", import.meta.url));
const self = fileURLToPath(import.meta.url);
const hosts = join(
  process.env["SystemRoot"] ?? "C:\\Windows",
  "System32/drivers/etc/hosts",
);
export const mapped = (text: string) =>
  text.split(/\r?\n/).some((line) => {
    const [address, ...names] = line.replace(/#.*/, "").trim().split(/\s+/);
    return (
      address === siteAddress && names.some((n) => n.toLowerCase() === siteName)
    );
  });
const isMapped = () => mapped(readFileSync(hosts, "utf8"));
export const listens = (port: number, host = "127.0.0.1") =>
  new Promise<boolean>((done) => {
    const s = connect({ port, host, timeout: 1000 });
    s.once("connect", () => (s.destroy(), done(true)));
    for (const e of ["error", "timeout"])
      s.once(e, () => (s.destroy(), done(false)));
  });
async function until(want: boolean, seconds: number) {
  for (let i = 0; i < seconds * 4; i++) {
    if ((await listens(4317)) === want) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
const schtasks = (...args: string[]) =>
  spawnSync("schtasks.exe", args, { encoding: "utf8", windowsHide: true });
const xml = (text: string) =>
  text.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
/**
 * Runs as this user after sign-in, because the app sign-ins and saved keys
 * belong to the user and are locked before that. It repeats every five minutes
 * and is ignored while running, so a crash does not take the site away.
 */
export function definition(user: string, node: string, folder: string) {
  const args = `--headless "${node}" server/start.ts --service`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>NullPointer at https://${siteName}/</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>${xml(user)}</UserId><Delay>PT15S</Delay>
    <Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
  </LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author"><Exec>
    <Command>C:\\Windows\\System32\\conhost.exe</Command>
    <Arguments>${xml(args)}</Arguments>
    <WorkingDirectory>${xml(folder)}</WorkingDirectory>
  </Exec></Actions>
</Task>`;
}
function certificate() {
  const { cert, key } = tlsFiles();
  if (existsSync(cert) && existsSync(key)) {
    const c = new X509Certificate(readFileSync(cert));
    const days = (Date.parse(c.validTo) - Date.now()) / 86_400_000;
    if (c.checkHost(siteName) && days > 30) return;
  }
  mkdirSync(join(profile(), "tls"), { recursive: true, mode: 0o700 });
  // Uses the certificate authority mkcert already set up on this computer.
  execFileSync(
    "mkcert",
    ["-cert-file", cert, "-key-file", key, siteName, siteAddress],
    { stdio: "pipe" },
  );
}
const quoted = (s: string) => "'" + s.replaceAll("'", "''") + "'";
const powershell = (command: string) =>
  spawnSync("powershell.exe", ["-NoProfile", "-Command", command], {
    stdio: "inherit",
    windowsHide: true,
  });
/** Runs one step of this file as administrator. Windows asks first. */
const elevated = (step: string) =>
  powershell(
    `Start-Process -Wait -WindowStyle Hidden -Verb RunAs -FilePath ${quoted(process.execPath)} -ArgumentList ${quoted(`"${self}" ${step}`)}`,
  );
export const ruleName = "NullPointerHub";
/** Lets in this program, on this port, from the home network. No port closes it. */
export const firewall = (node: string, port?: number) =>
  `Remove-NetFirewallRule -Name ${ruleName},${ruleName}Name -ErrorAction SilentlyContinue` +
  (port
    ? // The second one lets others ask for the name.
      `; New-NetFirewallRule -Name ${ruleName}Name -DisplayName 'NullPointer hub name (mDNS)' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 5353 -RemoteAddress LocalSubnet -Profile Private -Program ${quoted(node)} | Out-Null; New-NetFirewallRule -Name ${ruleName} -DisplayName 'NullPointer hub' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -RemoteAddress LocalSubnet -Profile Private -Program ${quoted(node)} | Out-Null`
    : "");
const allowed = () =>
  spawnSync(
    "powershell.exe",
    [
      ...["-NoProfile", "-Command"],
      `if (Get-NetFirewallRule -Name ${ruleName} -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }`,
    ],
    { windowsHide: true },
  ).status === 0;
function name() {
  if (isMapped()) return;
  // Only this step needs administrator rights.
  elevated("hosts");
  if (!isMapped())
    console.log(
      `The name is not set up yet. Allow the Windows prompt, or add this line to ${hosts} as an administrator:\n${siteAddress} ${siteName}`,
    );
}
async function start() {
  await until(false, 20);
  // The port closes a moment before Windows sees the old task end. Until then
  // it accepts a request to start and ignores it, so ask again.
  for (let i = 0; i < 8; i++) {
    const r = schtasks("/Run", "/TN", task);
    if (r.status) throw Error(r.stderr.trim());
    if (await until(true, 5)) return;
  }
  throw Error("It did not start. See " + join(profile(), "service.log"));
}
/** Asks the running copy to finish and close its files. */
async function stop() {
  const url = "http://127.0.0.1:4317/api/";
  const headers: Record<string, string> = { "x-nullpointer": "start" };
  const session = await fetch(url + "session", { headers })
    .then((r) => r.json())
    .catch(() => undefined);
  if (!session) return;
  headers["x-nullpointer"] = (session as { session: string }).session;
  headers["content-type"] = "application/json";
  await fetch(url + "shutdown", { method: "POST", headers, body: "{}" });
  if (!(await until(false, 20))) throw Error("The running copy did not stop.");
}
async function status() {
  const { cert } = tlsFiles();
  const until = existsSync(cert)
    ? new X509Certificate(readFileSync(cert)).validTo
    : "none";
  console.log("Name        ", isMapped() ? siteName : "not set up");
  console.log("Certificate ", until);
  console.log(
    "At sign-in  ",
    schtasks("/Query", "/TN", task).status ? "no" : "yes",
  );
  console.log("Running     ", (await listens(4317)) ? "yes" : "no");
  console.log(
    "HTTPS       ",
    (await listens(443, siteAddress)) ? `https://${siteName}/` : "no",
  );
  const settings = readHub(profile());
  const address = settings && addressOf(settings);
  console.log(
    "Hub         ",
    !settings
      ? "off"
      : !address
        ? `waiting for ${settings.network}`
        : `${(await listens(settings.port, address)) ? "on" : "NOT LISTENING"} at ${address}:${settings.port}`,
  );
}
async function share(args: string[]) {
  if (args.includes("off")) {
    writeHub(profile());
    if (allowed()) elevated("firewall");
    console.log("Other computers can no longer connect.");
    return;
  }
  const after = (flag: string) =>
    args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
  const found = networks();
  const network = args.includes("--proxy")
    ? proxied
    : (after("--network") ?? (found.length === 1 ? found[0]!.name : undefined));
  if (!network)
    throw Error(
      found.length
        ? `Say which network, with npm run local:hub -- --network NAME\n${found.map((n) => `  "${n.name}" ${n.address}`).join("\n")}`
        : "This computer is not on a home network.",
    );
  const port = Number(after("--port") ?? (network === proxied ? 4320 : 443));
  const settings = {
    ...{ network, port, shown: network === proxied ? 443 : port },
  };
  const address = addressOf(settings);
  if (!address) throw Error(`There is no network called ${network}.`);
  const { cert, key } = tlsFiles();
  if (!existsSync(cert) || !existsSync(key))
    throw Error("Run npm run local first. It makes the name and certificate.");
  writeHub(profile(), settings);
  if (network !== proxied) {
    elevated("firewall " + port);
    if (!allowed())
      console.log("The firewall rule was not added. Allow the Windows prompt.");
  } else
    console.log(
      `Send ${siteName} from your proxy to https://127.0.0.1:${port}, and keep the Host header.`,
    );
}
if (import.meta.main) {
  if (process.platform !== "win32")
    throw Error("This sets up Windows. Elsewhere, use npm start.");
  switch (process.argv[2]) {
    case "hosts": {
      const text = readFileSync(hosts, "utf8");
      if (!mapped(text))
        appendFileSync(
          hosts,
          (text.endsWith("\n") ? "" : "\r\n") +
            `${siteAddress} ${siteName}\r\n`,
        );
      break;
    }
    case "install": {
      certificate();
      name();
      const folder = mkdtempSync(join(tmpdir(), "np-task-"));
      try {
        const file = join(folder, "task.xml");
        const user = `${process.env["USERDOMAIN"]}\\${userInfo().username}`;
        writeFileSync(
          file,
          "\ufeff" + definition(user, process.execPath, root),
          "utf16le",
        );
        const r = schtasks("/Create", "/F", "/TN", task, "/XML", file);
        if (r.status) throw Error(r.stderr.trim());
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
      await stop();
      await start();
      await status();
      break;
    }
    // Runs as administrator, so it takes nothing but a port.
    case "firewall": {
      const port = Number(process.argv[3] ?? 0);
      if (!Number.isInteger(port) || port < 0 || port > 65535)
        throw Error("port");
      powershell(firewall(process.execPath, port || undefined));
      break;
    }
    case "hub":
      await share(process.argv.slice(3));
      await stop();
      await start();
      await status();
      if (readHub(profile())) {
        const page = `https://${siteName}/connect`;
        console.log(`\nWhat to do on the other computer: ${page}`);
        await browse(page);
      }
      break;
    case "start":
      await start();
      break;
    case "restart":
      await stop();
      await start();
      await status();
      break;
    case "remove":
      schtasks("/Delete", "/F", "/TN", task);
      await stop();
      rmSync(join(profile(), "tls"), { recursive: true, force: true });
      console.log(
        `Removed. Your questions are untouched. ${siteName} is still in ${hosts}.`,
      );
      break;
    default:
      await status();
  }
}
