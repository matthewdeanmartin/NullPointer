import { spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import type { Cli, CliName, Profile } from "../contracts/index.ts";

/**
 * Runs the user's own installed, unmodified vendor CLIs as text-only, one-shot
 * programs. This file must never read, store or relay a vendor credential.
 * See legal_and_tos/README.md before changing anything here.
 */
export class RunError extends Error {}

const windows = process.platform === "win32";
const home = homedir();
const known: Record<string, string[]> = {
  claude: [join(home, ".local/bin"), join(home, ".claude/local")],
  codex: [
    join(process.env["LOCALAPPDATA"] ?? home, "Programs/OpenAI/Codex/bin"),
  ],
};
const shared = windows
  ? [join(process.env["APPDATA"] ?? home, "npm")]
  : ["/opt/homebrew/bin", "/usr/local/bin", join(home, ".npm-global/bin")];
// Node cannot start .cmd launchers without a shell. Go to the program behind them.
const packages: Record<string, string[]> = {
  claude: [
    "node_modules/@anthropic-ai/claude-code/bin/claude.exe",
    "node_modules/@anthropic-ai/claude-code/cli.js",
  ],
  codex: ["node_modules/@openai/codex/bin/codex.js"],
};
const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};
function program(path: string, name: string) {
  if (!windows || !/\.(cmd|bat|ps1)$/i.test(path)) return path;
  return packages[name]
    ?.map((entry) => join(dirname(path), entry))
    .find(isFile);
}
export function locate(name: string, override = "") {
  if (override) return isFile(override) ? program(override, name) : undefined;
  const folders = [
    ...(process.env["PATH"] ?? "").split(delimiter).filter(Boolean),
    ...(known[name] ?? []),
    ...shared,
  ];
  for (const folder of folders)
    for (const ext of windows ? [".exe", ".cmd"] : [""]) {
      const path = join(folder, name + ext);
      const found = isFile(path) && program(path, name);
      if (found) return found;
    }
  return undefined;
}
/** Only the expected program names may be configured as an executable. */
export const validPath = (name: CliName, path: string) =>
  !path ||
  (new RegExp("^" + name + "(\\.(exe|cmd))?$", "i").test(basename(path)) &&
    isFile(path));

function start(path: string, args: string[], cwd: string, extra = {}) {
  const script = /\.m?js$/.test(path);
  // Started from inside another agent session, the CLI must not think it is nested.
  const { CLAUDECODE: _, CLAUDE_CODE_ENTRYPOINT: __, ...env } = process.env;
  return spawn(
    script ? process.execPath : path,
    script ? [path, ...args] : args,
    { cwd, env: { ...env, ...extra }, windowsHide: true },
  );
}
function collect(child: ChildProcess, signal: AbortSignal, input = "") {
  return new Promise<{ code: number | null; out: string; err: string }>(
    (resolve, reject) => {
      let out = "";
      let err = "";
      const stop = () => {
        child.kill();
        // An abort's reason is already an error.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        reject(signal.reason);
      };
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop, { once: true });
      child.stdout!.setEncoding("utf8").on("data", (s) => {
        out += s;
        if (out.length > 8_000_000) child.kill();
      });
      child.stderr!.setEncoding("utf8").on("data", (s) => {
        err = (err + s).slice(-20_000);
      });
      child.on("error", reject);
      child.on("close", (code) => {
        signal.removeEventListener("abort", stop);
        resolve({ code, out, err });
      });
      child.stdin!.on("error", () => {});
      child.stdin!.end(input);
    },
  );
}
const quick = (path: string, args: string[]) =>
  collect(start(path, args, home), AbortSignal.timeout(30_000));

const codexHome = () => process.env["CODEX_HOME"] || join(home, ".codex");
/** Codex always sends this file. There is no flag to stop it, so say so. */
export function codexInstructions() {
  for (const name of ["AGENTS.override.md", "AGENTS.md"]) {
    const file = join(codexHome(), name);
    if (isFile(file) && readFileSync(file, "utf8").trim()) return file;
  }
  return undefined;
}

export function parseStatus(
  name: CliName,
  r: { code: number | null; out: string; err: string },
): { auth: Cli["auth"]; method?: string } {
  if (name === "claude") {
    try {
      // The full status includes an email and organization. Keep neither.
      const s = JSON.parse(r.out);
      if (!s.loggedIn) return { auth: "signed-out" };
      return {
        auth: "ready",
        method:
          s.authMethod === "claude.ai" ? "Claude subscription" : "API billing",
      };
    } catch {
      return { auth: "unknown" };
    }
  }
  const text = r.out + r.err;
  if (/not logged in/i.test(text)) return { auth: "signed-out" };
  if (r.code === 0 && /logged in/i.test(text))
    return {
      auth: "ready",
      method: /chatgpt/i.test(text) ? "ChatGPT subscription" : "API billing",
    };
  return { auth: "unknown" };
}
export async function inspect(name: CliName, override = ""): Promise<Cli> {
  const path = locate(name, override);
  if (!path) return { id: name, found: false, auth: "unknown" };
  const base = { id: name, found: true, path };
  try {
    const [version, status] = await Promise.all([
      quick(path, ["--version"]),
      quick(
        path,
        name === "claude" ? ["auth", "status", "--json"] : ["login", "status"],
      ),
    ]);
    return {
      ...base,
      version: version.out.match(/\d+\.\d+\.\d+/)?.[0],
      ...parseStatus(name, status),
      instructions: name === "codex" ? codexInstructions() : undefined,
    };
  } catch {
    return { ...base, auth: "unknown" };
  }
}
/** Found on this machine, but their terms and isolation are not reviewed yet. */
export const others = () =>
  ["gemini", "opencode", "cursor-agent", "grok"].filter((n) => {
    const folders = (process.env["PATH"] ?? "").split(delimiter);
    return folders.some((f) =>
      (windows ? [".exe", ".cmd"] : [""]).some((e) => isFile(join(f, n + e))),
    );
  });

export const loginArgs = {
  claude: {
    subscription: ["auth", "login", "--claudeai"],
    api: ["auth", "login", "--console"],
  },
  codex: { subscription: ["login"] },
} as const;
/**
 * Starts the vendor's own sign-in, which opens the vendor's page in the user's
 * browser. Output is discarded and nothing is typed on the user's behalf.
 */
export function signIn() {
  let current: { name: CliName; child: ChildProcess } | undefined;
  let last: { name: CliName; ok: boolean } | undefined;
  return {
    state: () => ({ running: current?.name, last }),
    cancel() {
      current?.child.kill();
    },
    start(name: CliName, path: string, args: readonly string[], env = {}) {
      if (current) return false;
      last = undefined;
      const child = start(path, [...args], home, env);
      child.stdout.resume();
      child.stderr.resume();
      current = { name, child };
      const timer = setTimeout(() => child.kill(), 10 * 60_000);
      const done = (ok: boolean) => {
        clearTimeout(timer);
        if (current?.child !== child) return;
        current = undefined;
        last = { name, ok };
      };
      child.on("error", () => done(false));
      child.on("close", (code) => done(code === 0));
      return true;
    },
  };
}

const placeholder = "<instructions file>";
const schemaPlaceholder = "<reply format file>";
const toolsPlaceholder = "<tools file>";
const tokenName = "NULLPOINTER_TURN";
const object = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
/** Codex enforces these, so a reply always parses. */
const judgement = object({
  scores: { type: "array", items: { type: "number" } },
  choice: { type: "integer" },
  rationale: { type: "string" },
});
/**
 * The exact flags. Without a site address the app gets no tools at all. With
 * one it gets NullPointer's and nothing else: no shell, files, web or settings.
 */
export function command(name: CliName, model: string, effort = "", url = "") {
  if (name === "claude")
    return [
      ...["-p", "--output-format", "json", "--model", model],
      ...(effort ? ["--effort", effort] : []),
      ...["--system-prompt-file", placeholder],
      ...["--tools", "", "--strict-mcp-config", "--setting-sources", ""],
      ...(url
        ? [
            ...["--mcp-config", toolsPlaceholder],
            ...["--allowedTools", "mcp__nullpointer"],
            ...["--permission-mode", "dontAsk"],
          ]
        : []),
      ...["--disable-slash-commands", "--no-session-persistence"],
      "--no-chrome",
    ];
  const off = [
    ...["shell_tool", "unified_exec", "apps", "plugins", "hooks"],
    ...["multi_agent", "image_generation", "browser_use", "computer_use"],
    ...["in_app_browser", "view_image", "goals", "tool_suggest"],
    // Codex reaches tools through its script host, which has no disk or network.
    ...(url ? [] : ["code_mode_host"]),
  ];
  const config = [
    'web_search="disabled"',
    'approval_policy="never"',
    "skills.include_instructions=false",
    "include_environment_context=false",
    "include_permissions_instructions=false",
    "project_doc_max_bytes=0",
    "model_instructions_file=" + placeholder,
    ...(effort ? ["model_reasoning_effort=" + JSON.stringify(effort)] : []),
    ...(url
      ? [
          "url=" + JSON.stringify(url),
          "bearer_token_env_var=" + JSON.stringify(tokenName),
          'default_tools_approval_mode="approve"',
          "required=true",
        ].map((c) => "mcp_servers.nullpointer." + c)
      : []),
  ];
  return [
    ...["exec", "--ephemeral", "--ignore-user-config", "--ignore-rules"],
    ...["--skip-git-repo-check", "-s", "read-only", "--color", "never"],
    ...["--json", "--no-subagents", "-m", model],
    ...(url ? [] : ["--output-schema", schemaPlaceholder]),
    ...off.flatMap((f) => ["--disable", f]),
    ...config.flatMap((c) => ["-c", c]),
    "-",
  ];
}
export const addition = (name: CliName) =>
  name === "claude"
    ? "Claude Code adds your operating system, shell and a temporary folder path, which can contain your account name."
    : codexInstructions()
      ? "Codex also sends your global instructions file: " + codexInstructions()
      : undefined;

/** Turns CLI output into text and usage, or a short reason with no raw output. */
export function readOutput(
  name: CliName,
  r: { code: number | null; out: string; err: string },
) {
  const reason = (text: string) => {
    if (
      /not logged in|log ?in again|\/login|unauthori[sz]ed|\b401\b/i.test(text)
    )
      return "Sign in to the installed app again.";
    if (/limit|\b429\b|quota|credits/i.test(text))
      return "The account's usage limit was reached.";
    if (
      /unknown (option|feature|configuration)|unexpected argument/i.test(text)
    )
      return "This version of the installed app does not support the text-only flags. Update it.";
    if (/model/i.test(text)) return "The installed app rejected the model.";
    return "The installed app stopped without an answer.";
  };
  if (name === "claude") {
    let json: any;
    try {
      json = JSON.parse(r.out);
    } catch {
      throw new RunError(reason(r.err + r.out));
    }
    if (json.is_error || typeof json.result !== "string")
      throw new RunError(reason(String(json.result ?? json.subtype)));
    const u = json.usage ?? {};
    return {
      text: json.result as string,
      usage: {
        prompt_tokens:
          (u.input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0),
        completion_tokens: u.output_tokens ?? 0,
      },
    };
  }
  let text: string | undefined;
  let usage: { prompt_tokens?: number; completion_tokens?: number } = {};
  let failure = "";
  for (const line of r.out.split("\n")) {
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === "item.completed" && e.item?.type === "agent_message")
      text = e.item.text;
    if (e.type === "turn.completed")
      usage = {
        prompt_tokens: e.usage?.input_tokens,
        completion_tokens: e.usage?.output_tokens,
      };
    if (e.type === "turn.failed" || e.type === "error")
      failure += e.error?.message ?? e.message ?? "failed";
  }
  if (r.code !== 0 || failure) throw new RunError(reason(failure || r.err));
  return { text: text ?? "", usage };
}
async function temporary<T>(fn: (dir: string, cwd: string) => Promise<T>) {
  const dir = mkdtempSync(join(tmpdir(), "np-ask-"));
  try {
    const cwd = join(dir, "empty");
    mkdirSync(cwd);
    return await fn(dir, cwd);
  } finally {
    if (existsSync(dir))
      rmSync(dir, {
        ...{ recursive: true, force: true },
        ...{ maxRetries: 5, retryDelay: 100 },
      });
  }
}
/** Writes the files a command mentions and puts their paths in it. */
function fill(dir: string, args: string[], files: Record<string, string>) {
  const paths = Object.entries(files).map(([name, content], i) => {
    const path = join(dir, i + ".txt");
    writeFileSync(path, content, { mode: 0o600 });
    return [name, path] as const;
  });
  return args.map((arg) =>
    paths.reduce(
      (a, [name, path]) =>
        a === name ? path : a.replace(name, () => JSON.stringify(path)),
      arg,
    ),
  );
}
export const ask = (
  name: CliName,
  path: string,
  args: string[],
  system: string,
  user: string,
  signal: AbortSignal,
) =>
  temporary(async (dir, cwd) => {
    const real = fill(dir, args, {
      [placeholder]: system,
      [schemaPlaceholder]: JSON.stringify(judgement),
    });
    return readOutput(
      name,
      await collect(start(path, real, cwd), signal, user),
    );
  });
export const runTurn = (
  who: Profile,
  path: string,
  t: {
    system: string;
    opening: string;
    url: string;
    token: string;
    signal: AbortSignal;
  },
) =>
  temporary(async (dir, cwd) => {
    const name = who.provider as CliName;
    const args = fill(dir, command(name, who.model, who.effort, t.url), {
      [placeholder]: t.system,
      [toolsPlaceholder]: JSON.stringify({
        mcpServers: {
          nullpointer: {
            ...{ type: "http", url: t.url, alwaysLoad: true },
            headers: { Authorization: "Bearer " + t.token },
          },
        },
      }),
    });
    const child = start(path, args, cwd, { [tokenName]: t.token });
    return readOutput(name, await collect(child, t.signal, t.opening));
  });
export async function codexModels(path: string): Promise<string[]> {
  const { out } = await quick(path, ["debug", "models"]);
  return JSON.parse(out)
    .models.filter((m: any) => m.visibility === "list")
    .map((m: any) => String(m.slug));
}
