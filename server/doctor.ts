import { execFile } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
} from "node:fs";
import { X509Certificate } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  names,
  type Check,
  type Diagnosis,
  type Group,
  type Light,
} from "../contracts/doctor.ts";
import { clis, redact, type CliName, type Hub } from "../contracts/index.ts";
import { usualLimits } from "../contracts/review.ts";
import { copies, inspect, lacks } from "./cli.ts";
import { commit } from "./commit.ts";
import { addressOf, authority, readHub } from "./hub.ts";
import { listens, mapped, ruleName, siteName, tlsFiles } from "./local.ts";
import { keyring, routerHosts } from "./provider.ts";
import { hugoVersion } from "./site.ts";

/**
 * Looks at everything that has gone wrong for someone, or could. It only
 * reads: it never repairs, starts a turn or opens the database for writing.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts: string[]) => join(root, ...parts);
const windows = process.platform === "win32";
const day = 86_400_000;

export interface Patient {
  dir: string;
  /** The open database, or nothing to look at the file. */
  db?: DatabaseSync;
  /** When the running copy started. Missing in a terminal. */
  started?: number;
  hub?: Hub;
  /** The version, when this is the desktop app. */
  desktop?: string;
  /** Also ask OpenRouter about the saved key, and GitHub for a new version. */
  online?: boolean;
}
type Found = Pick<Check, "light" | "say"> &
  Partial<Pick<Check, "facts" | "command">>;
const ok = (facts?: string): Found => ({
  ...{ light: "green", say: "ok" },
  ...(facts ? { facts } : {}),
});
const found = (
  light: Light,
  say: Check["say"],
  facts?: string,
  command?: string,
): Found => ({
  ...{ light, say },
  ...(facts ? { facts } : {}),
  ...(command ? { command } : {}),
});
const unused = found("gray", "unused");

/** Without the home folder, which often holds a real name, however it is written. */
export const homeless = (text: string, instead: string, home = homedir()) =>
  // A home folder at the root names nobody.
  !/[^\\/]/.test(home)
    ? text
    : text.replace(
        new RegExp(
          home
            .split(/[\\/]/)
            .map((part) => part.replace(/[^\w\s]/g, "\\$&"))
            .join("[\\\\/]+"),
          windows ? "gi" : "g",
        ),
        () => instead,
      );
/** Output of a small program, or nothing if it is not there. */
const ask = (program: string, args: string[]) =>
  new Promise<string | undefined>((done) => {
    execFile(
      program,
      args,
      { encoding: "utf8", timeout: 20_000, windowsHide: true },
      (e, out) => done(e ? undefined : out),
    );
  });
/** The newest change under some folders of the checkout. */
export function newest(folders: string[], base = root): number {
  let time = 0;
  for (const folder of folders)
    for (const e of readdirSync(join(base, folder), {
      recursive: true,
      withFileTypes: true,
    }))
      if (e.isFile() && !/\.(spec|test)\.ts$/.test(e.name))
        time = Math.max(time, statSync(join(e.parentPath, e.name)).mtimeMs);
  return time;
}
/** Whether one version comes after another. Anything odd does not. */
export function newer(a: string, b: string) {
  const parts = (v: string) =>
    /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i]! > y[i]!;
}
/** Packages whose installed version is not the one in the lockfile. */
export function outdated(lock: string, installed: string) {
  type Lock = { packages: Record<string, { version?: string }> };
  const wanted = (JSON.parse(lock) as Lock).packages;
  const have = (JSON.parse(installed) as Lock).packages;
  // Packages for other systems are in the lockfile only, so those do not count.
  return Object.keys(have).filter(
    (k) => k && wanted[k]?.version !== have[k]?.version,
  );
}
const wellKnown: Partial<Record<string, string>> = {
  ...{ WD: "Everyone", BU: "Users", AU: "Authenticated Users" },
};
/** The name of an account, or its number when it is gone. */
const named = async (id: string) =>
  (wellKnown[id] ??
    (/^S-[\d-]+$/.test(id) &&
      (
        await ask("powershell.exe", [
          ...["-NoProfile", "-NonInteractive", "-Command"],
          `([Security.Principal.SecurityIdentifier]'${id}').Translate([Security.Principal.NTAccount]).Value`,
        ])
      )?.trim())) ||
  id;
/** Accounts that a Windows rule list lets in, apart from the expected ones. */
export const strangers = (sddl: string, me: string) => [
  ...new Set(
    [...sddl.matchAll(/\(A;[^;]*;[^;]*;[^;]*;[^;]*;([^;)]+)\)/g)]
      .map(([, who]) => who!)
      // The system, administrators, and "whoever made the file".
      .filter((who) => !["SY", "BA", "CO", "OW", me].includes(who)),
  ),
];

export async function examine(p: Patient): Promise<Diagnosis> {
  const { dir } = p;
  const file = join(dir, "archive.sqlite");
  let db = p.db;
  let problem = false;
  if (!db && existsSync(file))
    try {
      db = new DatabaseSync(file, { readOnly: true });
    } catch {
      problem = true;
    }
  const one = (sql: string, ...args: string[]) =>
    db?.prepare(sql).get(...args) as Record<string, any> | undefined;
  const all = (sql: string) =>
    (db?.prepare(sql).all() ?? []) as Record<string, any>[];
  /** Older databases lack some tables, which is not news here. */
  const calm = <T>(fn: () => T, otherwise: T) => {
    try {
      return fn();
    } catch {
      return otherwise;
    }
  };
  const setting = (key: string): string =>
    calm(
      () => one("SELECT value FROM settings WHERE key=?", key)?.["value"] ?? "",
      "",
    );
  const json = <T>(key: string, otherwise: T): T =>
    calm(() => {
      const saved = setting(key);
      return saved ? (JSON.parse(saved) as T) : otherwise;
    }, otherwise);
  const voices = calm(
    () => all("SELECT id,name,provider,model,route FROM profiles"),
    [],
  );
  const testing = setting("testing") === "1";
  const answering = json<string[]>("answering", []);
  const chosen = new Set([
    ...answering,
    setting("moderation.voice"),
    ...(json("peer", { mode: "off", voices: [] as string[] }).mode === "off"
      ? []
      : json("peer", { voices: [] as string[] }).voices),
    ...(json("closing", { on: false }).on
      ? json("closing", { voices: [] as string[] }).voices
      : []),
  ]);
  /** Voices that have something to do and depend on this provider. */
  const users = (provider: string) =>
    voices.filter(
      (v) => v["provider"] === provider && v["model"] && chosen.has(v["id"]),
    );
  /** A problem matters only with something that has a job here. */
  const matters = (provider: string, bad: Found): Found =>
    users(provider).length
      ? bad
      : bad.facts && provider !== "openrouter"
        ? found("gray", "app-unused", bad.facts)
        : unused;

  const checks: Promise<Check>[] = [];
  const look = (
    group: Group,
    id: keyof typeof names,
    fn: () => Found | Promise<Found>,
  ) => {
    checks.push(
      // Later, so that one that throws at once is caught like the others.
      Promise.resolve()
        .then(fn)
        .catch(() => found("yellow", "unknown"))
        .then((f) => ({
          ...{ id, group, name: names[id], ...f },
          ...(f.facts ? { facts: homeless(f.facts, "~").slice(0, 400) } : {}),
          // Works in PowerShell and in a Unix shell, and names nobody.
          ...(f.command ? { command: homeless(f.command, "$HOME") } : {}),
        })),
    );
  };

  look("program", "node", () => {
    const have = process.versions.node;
    if (p.desktop) return ok(have);
    const [major = 0, minor = 0] = have.split(".").map(Number);
    return major === 26 && minor >= 13
      ? ok(have)
      : found(
          ...(["red", "node-old"] as const),
          `${have}, and it needs ${readFileSync(at(".node-version"), "utf8").trim()}`,
        );
  });
  // The desktop app carries its own copy of all of this.
  if (!p.desktop) {
    look("program", "packages", () => {
      const inside = at("node_modules/.package-lock.json");
      if (!existsSync(inside))
        return found("red", "packages-missing", "", "npm ci");
      const old = outdated(
        readFileSync(at("package-lock.json"), "utf8"),
        readFileSync(inside, "utf8"),
      );
      return old.length
        ? found(
            ...(["yellow", "packages-old"] as const),
            old
              .slice(0, 3)
              .map((k) => k.replace(/^.*node_modules\//, ""))
              .join(", "),
            "npm ci",
          )
        : ok();
    });
    look("program", "build", () => {
      const page = at("dist/client/browser/index.html");
      if (!existsSync(page))
        return found("red", "build-missing", "", "npm run build");
      return newest(["client", "contracts"]) > statSync(page).mtimeMs
        ? found("yellow", "build-old", "", "npm run build")
        : ok();
    });
    look("program", "running", async () => {
      if (!p.started) return found("gray", "not-running", "", "npm start");
      return newest(["server", "contracts"]) > p.started
        ? found(
            ...(["yellow", "running-old"] as const),
            "",
            (await task()) ? "npm run local:restart" : "npm start",
          )
        : ok();
    });
  }
  look("program", "update", async () => {
    if (!p.online) return found("gray", "update-unasked");
    const github = (path: string) =>
      fetch(
        "https://api.github.com/repos/matthewdeanmartin/NullPointer/" + path,
        {
          headers: { "user-agent": "nullpointer", accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        },
      ).catch(() => undefined);
    if (p.desktop) {
      const res = await github("releases/latest");
      // Before the first release there is nothing newer.
      if (res?.status === 404) return ok(p.desktop);
      if (!res?.ok) return found("gray", "update-away");
      const tag = String((await res.json()).tag_name).replace(/^v/, "");
      return newer(tag, p.desktop)
        ? found("yellow", "update-release", `${p.desktop} → ${tag}`)
        : ok(p.desktop);
    }
    const mine = commit().replace("+", "");
    if (!mine) return found("gray", "update-own");
    const res = await github(`compare/${mine}...main`);
    // GitHub does not know a commit that was never pushed.
    if (res?.status === 404) return found("gray", "update-own", mine);
    if (!res?.ok) return found("gray", "update-away");
    const { ahead_by: behind } = await res.json();
    return behind > 0
      ? found(
          ...(["yellow", "update-behind"] as const),
          `${mine}, ${behind}`,
          "git pull && npm ci && npm run build",
        )
      : ok(mine);
  });
  look("program", "space", () => {
    const { bavail, bsize } = statfsSync(existsSync(dir) ? dir : homedir());
    const free = bavail * bsize;
    const facts = (free / 1e9).toFixed(1) + " GB";
    return free < 2e8
      ? found("red", "space-low", facts)
      : free < 1e9
        ? found("yellow", "space-low", facts)
        : ok(facts);
  });

  look("data", "folder", () => {
    if (!existsSync(dir)) return found("gray", "folder-missing", dir);
    try {
      accessSync(dir, constants.R_OK | constants.W_OK);
      if (existsSync(file)) accessSync(file, constants.R_OK | constants.W_OK);
    } catch {
      return found("red", "folder-locked", dir);
    }
    return ok(dir);
  });
  if (existsSync(dir)) {
    look("data", "place", () =>
      /^\\\\|onedrive|dropbox|google ?drive|icloud|syncthing|nextcloud/i.test(
        dir,
      )
        ? found("yellow", "place-synced", dir)
        : ok(),
    );
    look("data", "access", async () => {
      if (!windows)
        return statSync(dir).mode & 0o077
          ? found("yellow", "access-open", dir, `chmod 700 "${dir}"`)
          : ok();
      const system = join(
        process.env["SystemRoot"] ?? "C:\\Windows",
        "System32",
      );
      const me = /S-1-5-[\d-]+/.exec(
        (await ask(join(system, "whoami.exe"), ["/user", "/fo", "csv"])) ?? "",
      )?.[0];
      const folder = mkdtempSync(join(tmpdir(), "np-doctor-"));
      try {
        const rules = join(folder, "rules.txt");
        await ask(join(system, "icacls.exe"), [dir, "/save", rules, "/q"]);
        const others = await Promise.all(
          strangers(readFileSync(rules, "utf16le"), me ?? "").map(named),
        );
        return others.length
          ? found(
              ...(["yellow", "access-open"] as const),
              others.join(", "),
              `icacls "${dir}"`,
            )
          : ok();
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });
  }
  const latest = readdirSync(new URL(".", import.meta.url)).filter((f) =>
    /^\d{3}\.sql$/.test(f),
  ).length;
  const schema = calm(
    () => Number(one("PRAGMA user_version")?.["user_version"]),
    0,
  );
  look("data", "database", () => {
    if (problem) return found("red", "database-broken", file);
    if (!db) return found("gray", "folder-missing");
    const size = (statSync(file).size / 1e6).toFixed(1) + " MB";
    if (schema > latest)
      return found("red", "database-newer", `${schema}, not ${latest}`);
    let sound: unknown;
    try {
      sound = one("PRAGMA quick_check")?.["quick_check"];
    } catch {
      // Not a database at all.
    }
    if (sound !== "ok" || all("PRAGMA foreign_key_check").length)
      return found("red", "database-broken", file);
    return schema < latest ? found("gray", "database-older", size) : ok(size);
  });
  look("data", "search", () => {
    if (!db || schema < latest) return unused;
    const count = (from: string) =>
      one(`SELECT count(*) n FROM ${from}`)?.["n"];
    const [have, want] = [count("search"), count("documents")];
    return have === want
      ? ok(String(have))
      : found("yellow", "search-off", `${have} / ${want}`);
  });
  look("data", "backup", () => {
    if (!calm(() => one("SELECT count(*) n FROM revisions")?.["n"], 0))
      return unused;
    const times = readdirSync(dir)
      .filter((f) => /^backup-.*\.sqlite$/.test(f))
      .map((f) => statSync(join(dir, f)).mtimeMs);
    if (!times.length) return found("yellow", "backup-none");
    const last = Math.max(...times);
    const facts = new Date(last).toISOString().slice(0, 10);
    return Date.now() - last > 31 * day
      ? found("yellow", "backup-old", facts)
      : ok(facts);
  });

  look("voices", "answers", () => {
    if (testing) return found("yellow", "testing");
    const who = voices.filter((v) => v["model"] && answering.includes(v["id"]));
    return who.length
      ? ok(who.map((v) => v["name"]).join(", "))
      : found("yellow", "answers-nobody");
  });
  look("voices", "moderates", () => {
    const who = voices.find((v) => v["id"] === setting("moderation.voice"));
    return who?.["model"] ? ok(who["name"]) : found("gray", "moderates-nobody");
  });
  const app = async (name: CliName): Promise<Found> => {
    const override = setting("path." + name);
    const a = await inspect(name, override);
    if (!a.found || !a.path) return matters(name, found("red", "app-missing"));
    const facts = [a.version, a.path].filter(Boolean).join(", ");
    const missing = await lacks(name, a.path);
    if (missing.length)
      return matters(
        name,
        found("red", "app-old", `${facts}: ${missing.slice(0, 4).join(", ")}`),
      );
    const login = name === "claude" ? "claude auth login" : "codex login";
    if (a.auth === "signed-out")
      return matters(name, found("red", "app-signed-out", facts, login));
    if (a.auth !== "ready")
      return matters(
        name,
        found(
          ...(["yellow", "app-unknown"] as const),
          facts,
          name === "claude" ? "claude auth status" : "codex login status",
        ),
      );
    const more = override ? [] : copies(name).filter((c) => c !== a.path);
    if (more.length)
      return matters(
        name,
        found("yellow", "app-several", [facts, ...more].join("; ")),
      );
    return users(name).length ? ok(facts) : found("gray", "app-unused", facts);
  };
  for (const name of clis) look("voices", name, () => app(name));
  let key: string | null | undefined;
  const store = (async () => {
    key = await (await keyring()).getPassword();
  })().then(
    () => true,
    () => false,
  );
  look("voices", "keys", async () =>
    (await store) ? ok() : matters("openrouter", found("red", "keys-closed")),
  );
  look("voices", "openrouter", async () => {
    if (!(await store)) return matters("openrouter", found("red", "unknown"));
    if (!key) return matters("openrouter", found("red", "key-missing"));
    if (!p.online) return found("gray", "key-saved");
    // This only asks about the key. It costs nothing and sends no question.
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { authorization: "Bearer " + key },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
    if (!res) return matters("openrouter", found("red", "openrouter-away"));
    if (res.status === 401 || res.status === 403)
      return matters("openrouter", found("red", "key-refused"));
    if (!res.ok)
      return matters(
        "openrouter",
        found("yellow", "openrouter-away", String(res.status)),
      );
    const { data } = await res.json();
    if (typeof data?.limit_remaining === "number" && data.limit_remaining <= 0)
      return matters("openrouter", found("red", "key-empty"));
    const pinned = users("openrouter").filter((v) => v["route"]);
    const models = [...new Set(pinned.map((v) => String(v["model"])))];
    const lists = await Promise.all(models.map((model) => routerHosts(model)));
    for (const v of pinned) {
      const hosts = lists[models.indexOf(v["model"])]!;
      const route = String(v["route"]).toLowerCase();
      if (!hosts.some((h) => h === route || h.startsWith(route + "/")))
        return found(
          "yellow",
          "openrouter-host",
          [v["model"], ...hosts].join(" · "),
        );
    }
    return ok();
  });
  look("voices", "ollama", async () => {
    const mine = users("ollama");
    // Always this computer, as in provider.ts.
    const res = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(3000),
    }).catch(() => undefined);
    if (!res?.ok) return mine.length ? found("red", "ollama-away") : unused;
    if (!mine.length) return found("gray", "app-unused");
    const have = ((await res.json()).models ?? []).map((m: any) =>
      String(m.name),
    );
    const gone = mine
      .map((v) => String(v["model"]))
      .filter((m) => !have.includes(m) && !have.includes(m + ":latest"));
    return gone.length
      ? found(
          ...(["red", "ollama-model"] as const),
          gone.join(", "),
          "ollama pull " + gone[0],
        )
      : ok(mine.map((v) => v["model"]).join(", "));
  });
  look("voices", "turns", () => {
    const runs = calm(
      () =>
        all(
          "SELECT json_extract(spec,'$.persona.id') id,json_extract(spec,'$.persona.name') name,state,error,max(created) created FROM runs WHERE purpose='turn' AND state<>'running' GROUP BY 1 ORDER BY created DESC",
        ),
      [],
    );
    if (!runs.length) return found("gray", "turns-none");
    // One that nobody uses any more is history.
    const bad = runs.filter(
      (r) =>
        r["state"] === "failed" &&
        voices.some((v) => v["id"] === r["id"] && v["model"]),
    );
    return bad.length
      ? found(
          ...(["yellow", "turns-failed"] as const),
          bad
            .map((r) => `${r["name"]}, ${r["created"]}: ${r["error"]}`)
            .join("; "),
        )
      : ok(runs[0]!["created"]);
  });
  look("voices", "limits", () => {
    const most = json("limits", usualLimits).perDay;
    const used = calm(
      () =>
        one(
          "SELECT count(*) n FROM runs WHERE purpose='turn' AND json_extract(spec,'$.role') IN ('reviewer','closer') AND created>=datetime('now','-1 day')",
        )?.["n"] ?? 0,
      0,
    );
    if (!used) return unused;
    return used >= most
      ? found("yellow", "limit-reached", `${used} / ${most}`)
      : ok(`${used} / ${most}`);
  });

  let asked: Promise<boolean> | undefined;
  /** Whether Windows starts NullPointer by itself. */
  const task = () =>
    (asked ??= windows
      ? ask("schtasks.exe", ["/Query", "/TN", "NullPointer"]).then(
          (out) => out !== undefined,
        )
      : Promise.resolve(false));
  if (!p.desktop) {
    const { cert } = tlsFiles(dir);
    const local = existsSync(cert);
    const again = "npm run local";
    look("others", "name", () => {
      if (!local) return unused;
      const hosts = join(
        process.env["SystemRoot"] ?? "C:\\Windows",
        "System32/drivers/etc/hosts",
      );
      return mapped(readFileSync(windows ? hosts : "/etc/hosts", "utf8"))
        ? ok(siteName)
        : found("yellow", "name-missing", siteName, again);
    });
    look("others", "certificate", () => {
      if (!local) return unused;
      const data = readFileSync(cert);
      const ends = new Date(new X509Certificate(data).validTo);
      const facts = ends.toISOString().slice(0, 10);
      const left = ends.getTime() - Date.now();
      if (left < 0) return found("red", "certificate-old", facts, again);
      if (left < 30 * day)
        return found("yellow", "certificate-soon", facts, again);
      return authority(data)
        ? ok(facts)
        : found("yellow", "certificate-untrusted", facts, "mkcert -install");
    });
    look("others", "startup", async () =>
      !local || !windows
        ? unused
        : (await task())
          ? ok()
          : found("yellow", "startup-missing", "", again),
    );
    look("others", "log", () => {
      const log = join(dir, "service.log");
      if (!existsSync(log) || Date.now() - statSync(log).mtimeMs > day)
        return local ? ok() : unused;
      const last = readFileSync(log, "utf8").trim().split("\n").at(-1) ?? "";
      return found("yellow", "log-recent", redact(last));
    });
    const settings = calm(() => readHub(dir), undefined);
    look("others", "hub", async () => {
      if (!settings) return found("gray", "hub-off");
      // From a terminal, see if something listens there.
      if (!p.hub) {
        const address = addressOf(settings);
        return address && (await listens(settings.port, address))
          ? ok(address)
          : found("yellow", "not-running", "", "npm start");
      }
      return p.hub.address
        ? ok(p.hub.url)
        : found("red", "hub-down", p.hub.problem);
    });
    if (settings) {
      if (p.hub?.address)
        look("others", "announced", () =>
          p.hub!.announced ? ok() : found("yellow", "announced-not"),
        );
      if (windows && settings.network !== "proxy")
        look("others", "firewall", async () => {
          const out = await ask("powershell.exe", [
            ...["-NoProfile", "-NonInteractive", "-Command"],
            `[bool](Get-NetFirewallRule -Name ${ruleName} -ErrorAction SilentlyContinue | Where-Object Enabled -eq 'True'); (Get-NetConnectionProfile -InterfaceAlias '${settings.network.replaceAll("'", "''")}' -ErrorAction SilentlyContinue).NetworkCategory`,
          ]);
          if (out === undefined) return found("yellow", "unknown");
          const [rule, network = ""] = out.trim().split(/\r?\n/);
          if (rule !== "True")
            return found(
              ...(["red", "firewall-closed"] as const),
              "",
              "npm run local:hub",
            );
          return network === "Public"
            ? found("red", "firewall-public", settings.network)
            : ok(network);
        });
    }
  }
  look("publish", "hugo", async () => {
    const out = await ask("hugo", ["version"]);
    if (out === undefined) return found("gray", "hugo-missing", hugoVersion);
    return out.includes(`v${hugoVersion}`)
      ? ok(hugoVersion)
      : found("yellow", "hugo-other", hugoVersion);
  });
  try {
    return {
      ...{ at: new Date().toISOString(), online: !!p.online },
      checks: await Promise.all(checks),
    };
  } finally {
    if (!p.db) db?.close();
  }
}
