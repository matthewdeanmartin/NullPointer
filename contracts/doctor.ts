/** Gray is for things you do not use, which is not a problem. */
export type Light = "green" | "yellow" | "red" | "gray";
export const groups = {
  program: "NullPointer itself",
  data: "Your questions",
  voices: "Voices",
  others: "Other computers",
  publish: "Publishing",
  browser: "This browser",
} as const;
export type Group = keyof typeof groups;
export interface Check {
  id: string;
  group: Group;
  light: Light;
  /** One of the names below. */
  name: string;
  /** One of the findings below. */
  say: keyof typeof findings;
  /** Versions, places and numbers. Never the text of a question or a secret. */
  facts?: string;
  /** Something to type in a terminal. */
  command?: string;
}
export interface Diagnosis {
  at: string;
  /** True if services on the internet were asked too. */
  online: boolean;
  checks: Check[];
}
export const names = {
  node: "Node.js",
  packages: "Packages",
  build: "Pages",
  running: "Running copy",
  port: "Port",
  space: "Disk space",
  update: "Updates",
  folder: "Folder",
  place: "Where it is kept",
  access: "Who can read it",
  database: "Database",
  search: "Search",
  backup: "Backup",
  answers: "Who answers",
  moderates: "Who moderates",
  claude: "Claude Code",
  codex: "Codex",
  openrouter: "OpenRouter",
  ollama: "Ollama",
  keys: "Saved keys",
  turns: "Latest turns",
  limits: "Daily limit",
  name: "Local name",
  certificate: "Certificate",
  startup: "Start with Windows",
  log: "Startup problems",
  hub: "Hub",
  announced: "Name on the network",
  firewall: "Firewall",
  hugo: "Hugo",
  version: "Page and server",
  storage: "Browser storage",
  sandbox: "Running snippets",
  clock: "Clock",
  speed: "Speed",
} as const;
/** What was found, what to do, and the page that does it. */
export const findings = {
  ok: ["Fine."],
  unused: ["Not used."],
  unknown: ["This could not be checked."],

  "node-old": [
    "This Node.js does not fit.",
    "Install the version shown, then run npm ci again.",
  ],
  "packages-missing": [
    "The packages are not installed.",
    "Install them in the NullPointer folder.",
  ],
  "packages-old": [
    "Some packages do not match this version of NullPointer.",
    "Install them again. This happens after an update.",
  ],
  "build-missing": ["The pages were never built.", "Build them."],
  "build-old": [
    "The pages are older than the code.",
    "Build them again, then restart NullPointer.",
  ],
  "running-old": [
    "The running copy is older than the code on disk.",
    "Restart it.",
  ],
  "not-running": ["NullPointer is not running.", "Start it."],
  "port-taken": [
    "Another program uses NullPointer's port.",
    "Close that program, or set PORT to another number before you start NullPointer.",
  ],
  "update-unasked": ["Not checked. Ask the internet too to see."],
  "update-behind": [
    "There is a newer version.",
    "Get it, then restart NullPointer. Your questions stay.",
  ],
  "update-release": [
    "There is a newer version.",
    "Download it from the Releases page on GitHub.",
  ],
  "update-own": ["This copy has changes of its own, so it cannot be compared."],
  "update-away": ["GitHub could not be reached."],
  "space-low": [
    "The disk is almost full.",
    "Make room. A full disk can stop NullPointer from saving.",
  ],

  "folder-missing": [
    "There are no questions here yet. The folder is made at the first start.",
  ],
  "folder-locked": [
    "NullPointer cannot write to its folder.",
    "Check the permissions of the folder shown.",
  ],
  "place-synced": [
    "The folder is synced or on a network. That can damage the database.",
    "Move it to a normal folder and set NULLPOINTER_HOME to that place.",
  ],
  "access-open": [
    "Other accounts or programs may read your questions.",
    "SECURITY.md shows how to close the folder.",
  ],
  "database-broken": [
    "The database is damaged.",
    "Stop NullPointer, keep a copy of the folder, and restore your newest backup.",
  ],
  "database-newer": [
    "A newer NullPointer used this database.",
    "Update this copy. An older one cannot open it.",
  ],
  "database-older": [
    "The database is from an older version. It is upgraded at the next start, after a backup.",
  ],
  "search-off": [
    "The search index does not match your questions.",
    "Use Rebuild search.",
    "/settings#maintenance",
  ],
  "backup-none": [
    "There is no backup yet.",
    "Make one, and keep a copy on another disk.",
    "/settings#maintenance",
  ],
  "backup-old": [
    "The newest backup is over a month old.",
    "Make a new one, and keep a copy on another disk.",
    "/settings#maintenance",
  ],

  "answers-nobody": [
    "Nobody answers, so a question you post stays unanswered.",
    "Tick someone under Answers.",
    "/settings#roles",
  ],
  testing: [
    "Test mode is on. Socrates, a script, answers and no model is asked.",
    "Turn it off to get real answers.",
    "/settings#testing",
  ],
  "moderates-nobody": ["Nobody checks questions. That is fine."],
  "app-missing": [
    "You chose this voice, but its app was not found.",
    "Install it, or give its place under Program location.",
    "/settings#models",
  ],
  "app-signed-out": [
    "The app is signed out.",
    "Sign in again.",
    "/settings#models",
  ],
  "app-unknown": [
    "The app is there, but it did not say whether it is signed in.",
    "Run the command and read what it says.",
  ],
  "app-old": [
    "This copy of the app is too old for NullPointer.",
    "Update the copy shown.",
  ],
  "app-several": [
    "There are several copies of this app. NullPointer uses the first.",
    "If that is the wrong one, choose another under Program location, or remove it.",
    "/settings#models",
  ],
  "app-unused": ["Installed, but no voice uses it."],
  "key-missing": [
    "You chose this voice, but there is no API key.",
    "Save a key.",
    "/settings#models",
  ],
  "key-refused": [
    "OpenRouter refused the key.",
    "Make a new key at OpenRouter and save it.",
    "/settings#models",
  ],
  "key-empty": [
    "The key works, but its credit or limit is used up.",
    "Add credit at OpenRouter.",
  ],
  "key-saved": ["A key is saved. Ask the internet too to see if it works."],
  "openrouter-host": [
    "The key works, but the selected host is not listed for this model.",
    "Check the model ID and use Find hosts to choose a listed host.",
    "/settings#models",
  ],
  "openrouter-away": [
    "OpenRouter could not be reached.",
    "Check your connection, VPN and firewall.",
  ],
  "keys-closed": [
    "The system's credential store does not open.",
    "On Linux, install and unlock a keyring such as gnome-keyring. Without one, OpenRouter cannot be used.",
  ],
  "ollama-away": [
    "You chose this voice, but Ollama does not reply.",
    "Start Ollama.",
  ],
  "ollama-model": [
    "Ollama runs, but does not have the model you chose.",
    "Download the model, or choose another.",
    "/settings#models",
  ],
  "turns-none": ["No voice has had a turn yet."],
  "turns-failed": [
    "The newest turn of a voice failed.",
    "Read the reason, fix it, and choose Ask again on the question.",
  ],
  "limit-reached": [
    "Voices reached the daily limit for reviews and close votes.",
    "Wait, or raise it.",
    "/settings#limits",
  ],

  "name-missing": [
    "The local name is not in the hosts file.",
    "Run the setup again and allow the Windows prompt.",
  ],
  "certificate-old": [
    "The certificate has expired, so browsers warn.",
    "Run the setup again.",
  ],
  "certificate-soon": [
    "The certificate expires within a month.",
    "Run the setup again.",
  ],
  "certificate-untrusted": [
    "The authority that signed the certificate was not found on this computer.",
    "Run mkcert -install, then the setup again.",
  ],
  "startup-missing": [
    "NullPointer has a local name, but does not start by itself.",
    "Run the setup again.",
  ],
  "log-recent": [
    "NullPointer had a problem in the last day.",
    "The message is shown. If it is over, ignore it.",
  ],
  "hub-off": ["Only this computer can use it."],
  "hub-down": [
    "The hub is on, but other computers cannot connect.",
    "Read the reason shown.",
  ],
  "announced-not": [
    "The name could not be announced, so others may not find it.",
    "Use the line for the hosts file on the page.",
    "/connect",
  ],
  "firewall-closed": [
    "Windows has no rule that lets other computers in.",
    "Run the command and allow the Windows prompt.",
  ],
  "firewall-public": [
    "Windows treats this network as public, so its rule for the hub does not apply.",
    "If this is your home network, set it to private in the Windows network settings.",
  ],

  "hugo-missing": ["Hugo is not installed. You need it only to publish."],
  "hugo-other": [
    "This is not the version of Hugo that NullPointer was tested with.",
    "Install the version shown before you publish.",
  ],

  "version-old": [
    "This page and the server are different versions.",
    "Restart NullPointer, then reload this page.",
  ],
  "storage-off": [
    "This browser does not keep settings such as the language.",
    "Allow site data for this address.",
  ],
  "sandbox-off": [
    "Code blocks cannot run here.",
    "An extension or a very strict browser may block them.",
  ],
  "clock-off": [
    "This computer's clock and the server's differ.",
    "Set both clocks automatically. Wrong clocks break sign-ins and certificates.",
  ],
  "speed-slow": [
    "The server takes long to reply.",
    "A slow disk, a VPN or name lookups can cause this.",
  ],
} satisfies Record<string, [what: string, todo?: string, page?: string]>;
const order: Light[] = ["red", "yellow", "green", "gray"];
export const lightNames: Record<Light, string> = {
  red: "Broken",
  yellow: "Look at this",
  green: "Good",
  gray: "Off",
};
export const heads: Record<Light, string> = {
  red: "Something is broken",
  yellow: "It works, but look at this",
  green: "All good",
  gray: "Nothing to check",
};
export const worst = (checks: Check[]) =>
  order.find((l) => checks.some((c) => c.light === l)) ?? "gray";
export const counts = (checks: Check[]) =>
  order.map((l) => [l, checks.filter((c) => c.light === l).length] as const);
/** For pasting into an issue or an agent. English, so anyone can help. */
export function report({ at, online, checks }: Diagnosis) {
  return [
    `NullPointer doctor, ${at}${online ? ", with internet" : ""}`,
    ...Object.entries(groups).flatMap(([key, title]) => {
      const mine = checks.filter((c) => c.group === key);
      if (!mine.length) return [];
      return [
        `\n${title}`,
        ...mine.map((c) => {
          const [what, todo] = findings[c.say] as string[];
          return [
            `[${lightNames[c.light]}] ${c.name}: ${what}`,
            c.facts && `(${c.facts})`,
            todo && `-> ${todo}`,
            c.command && `\`${c.command}\``,
          ]
            .filter(Boolean)
            .join(" ");
        }),
      ];
    }),
  ].join("\n");
}
