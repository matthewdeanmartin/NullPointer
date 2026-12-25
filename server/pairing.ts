import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  shortPrint,
  macTrust,
  systemNames,
  systemOf,
  systems,
  trustCommands,
  trustPath,
} from "../contracts/connect.ts";
import type { Device } from "../contracts/index.ts";
import { check, type Store } from "./store.ts";

/** No 0, O, 1 or I, because someone reads this from one screen to another. */
const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const minutes = 5;
const guesses = 5;
/** A __Host- cookie is only ever sent over HTTPS to this exact name. */
export const cookieName = "__Host-nullpointer";
const digest = (text: string) => createHash("sha256").update(text).digest();

/** Lets a browser on another computer in with a code from this one. */
export function pairing(s: Store, now = Date.now) {
  let waiting: { hash: Buffer; until: number; left: number } | undefined;
  return {
    /** One at a time. A new code ends the one before. */
    code() {
      const code = Array.from(
        { length: 8 },
        () => letters[randomInt(letters.length)],
      ).join("");
      const until = now() + minutes * 60_000;
      waiting = { hash: digest(code), until, left: guesses };
      return { code: code.slice(0, 4) + "-" + code.slice(4), minutes };
    },
    /** The secret for this browser, or nothing. It never says what was wrong. */
    pair(code: string, name: string) {
      if (!waiting || waiting.until < now() || waiting.left-- <= 0) {
        waiting = undefined;
        return undefined;
      }
      const typed = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!timingSafeEqual(digest(typed), waiting.hash)) return undefined;
      waiting = undefined;
      check(s.row("SELECT count(*) n FROM devices")["n"] < 20);
      const secret = randomBytes(32).toString("hex");
      s.run(
        "INSERT INTO devices(id,name,hash) VALUES(?,?,?)",
        ...[randomUUID(), name, digest(secret).toString("hex")],
      );
      return secret;
    },
    /** Asked on every request, so revoking works at once. */
    known(cookies = "") {
      const secret = cookies
        .split(/;\s*/)
        .find((c) => c.startsWith(cookieName + "="))
        ?.slice(cookieName.length + 1);
      if (!secret || !/^[0-9a-f]{64}$/.test(secret)) return false;
      const found = s.one(
        "SELECT id FROM devices WHERE hash=?",
        digest(secret).toString("hex"),
      );
      if (!found) return false;
      s.run(
        "UPDATE devices SET used=CURRENT_TIMESTAMP WHERE id=? AND (used IS NULL OR used<datetime('now','-1 minute'))",
        found["id"],
      );
      return true;
    },
    list: () =>
      s.all(
        "SELECT id,name,created,used FROM devices ORDER BY rowid",
      ) as Device[],
    revoke: (id: string) => s.run("DELETE FROM devices WHERE id=?", id),
  };
}

const words = {
  en: {
    title: "Connect this computer",
    trust: "First time here? Trust it",
    warned:
      "Your browser may have warned you about this page. These steps end that, once for all browsers of this kind.",
    get: "Download the certificate",
    compare:
      "Check that the computer that runs NullPointer shows the same number under Settings → Other computers:",
    stop: "If it does not, stop. Someone may be in between.",
    run: "Follow the steps for this computer.",
    where: {
      windows: "In PowerShell. Windows asks if you are sure.",
      debian: "In a terminal.",
      fedora: "In a terminal.",
    },
    firefox:
      "Firefox on Linux has its own list: Settings → Privacy & Security → Certificates → View Certificates → Authorities → Import.",
    again:
      "Close the browser completely and open this page again. The warning is gone.",
    pair: "Pair this browser",
    how: "On the computer that runs NullPointer, open Settings → Other computers and choose Pair a browser. Type the code here, but not while your browser warns about this page.",
    code: "Code",
    name: "A name for this browser",
    example: "Laptop, Edge",
    go: "Pair",
    wrong:
      "That did not work. A code lasts five minutes, works once and allows five tries. Get a new one if you are not sure.",
  },
  es: {
    title: "Conecta este ordenador",
    trust: "¿Primera vez aquí? Confía en él",
    warned:
      "Puede que tu navegador te haya avisado sobre esta página. Estos pasos lo resuelven, una vez para todos los navegadores de este tipo.",
    get: "Descargar el certificado",
    compare:
      "Comprueba que el ordenador donde funciona NullPointer muestra el mismo número en Ajustes → Otros ordenadores:",
    stop: "Si no es así, para. Puede haber alguien en medio.",
    run: "Sigue los pasos para este ordenador.",
    where: {
      windows: "En PowerShell. Windows pregunta si estás seguro.",
      debian: "En una terminal.",
      fedora: "En una terminal.",
    },
    firefox:
      "Firefox en Linux tiene su propia lista: Ajustes → Privacidad y seguridad → Certificados → Ver certificados → Autoridades → Importar.",
    again:
      "Cierra el navegador por completo y vuelve a abrir esta página. El aviso ya no está.",
    pair: "Vincula este navegador",
    how: "En el ordenador donde funciona NullPointer, abre Ajustes → Otros ordenadores y elige Vincular un navegador. Escribe aquí el código, pero no mientras el navegador avise sobre esta página.",
    code: "Código",
    name: "Un nombre para este navegador",
    example: "Portátil, Edge",
    go: "Vincular",
    wrong:
      "No ha funcionado. Un código dura cinco minutos, sirve una vez y permite cinco intentos. Pide otro si no estás seguro.",
  },
};
const safe = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** What an unknown browser gets. It holds nothing of yours and runs no script. */
export function pairPage({
  language = "",
  agent = "",
  sha256 = "",
  failed = false,
}: {
  language?: string | undefined;
  agent?: string | undefined;
  sha256?: string | undefined;
  failed?: boolean;
} = {}) {
  const lang = /^\s*es\b/i.test(language) ? "es" : "en";
  const t = words[lang];
  const here = systemOf(agent);
  const steps = systems
    .map(
      (s) => `<details${s === here ? " open" : ""}>
<summary>${systemNames[s]}</summary>
${
  s === "macos"
    ? `<p>${safe(macTrust[lang])}</p>`
    : `<p>${t.where[s]}</p>
<pre tabindex="0">${safe(trustCommands[s])}</pre>
${s === "windows" ? "" : `<p>${t.firefox}</p>`}`
}
</details>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t.title} · NullPointer</title>
<style>
:root{color-scheme:light dark}
body{margin:0;font:17px/1.6 system-ui,sans-serif;color:light-dark(#1b2733,#eef3f7);background:light-dark(#f5f7f8,#0f1b2b)}
main{max-width:640px;margin:6vh auto;padding:0 20px}
h2{margin-top:36px;padding-top:18px;border-top:1px solid light-dark(#c3cdd4,#38506b)}
label{display:block;margin:16px 0;font-weight:600}
input{display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:10px;font:inherit;border:1px solid light-dark(#565c65,#8ea3b8);border-radius:4px}
#code{font:600 24px ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase}
button,.button{display:inline-block;padding:10px 22px;font:inherit;font-weight:650;text-decoration:none;border:0;border-radius:4px;color:light-dark(#fff,#0b2230);background:light-dark(#0b6464,#5fd0c5)}
.print{font:700 24px ui-monospace,monospace;letter-spacing:.06em}
pre{padding:12px 14px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 ui-monospace,monospace;background:light-dark(#e6ecef,#0a1420);border-radius:4px}
summary{cursor:pointer;font-weight:600}
[role=alert]{padding:10px 14px;border-left:6px solid #b98a00;color:light-dark(#4d3600,#ffe7b3);background:light-dark(#fbf0d3,#443515)}
</style>
</head>
<body>
<main>
<h1>${t.title}</h1>
${failed ? `<p role="alert">${t.wrong}</p>` : ""}
${
  sha256 && !failed
    ? `<h2>1. ${t.trust}</h2>
<p>${t.warned}</p>
<p><a class="button" href="${trustPath}">${t.get}</a></p>
<p>${t.compare}</p>
<p class="print">${shortPrint(sha256)}</p>
<p>${t.stop}</p>
<p>${t.run}</p>
${steps}
<p>${t.again}</p>
<h2>2. ${t.pair}</h2>`
    : `<h2>${t.pair}</h2>`
}
<p>${t.how}</p>
<form method="post" action="/pair">
<label>${t.code}<input id="code" name="code" required maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
<label>${t.name}<input name="name" required maxlength="60" placeholder="${t.example}"></label>
<button>${t.go}</button>
</form>
</main>
</body>
</html>`;
}
