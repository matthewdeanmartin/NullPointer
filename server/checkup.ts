import { styleText } from "node:util";
import {
  counts,
  findings,
  groups,
  lightNames,
  names,
  report,
  type Diagnosis,
} from "../contracts/doctor.ts";
import { redact } from "../contracts/index.ts";
import { examine } from "./doctor.ts";
import { profile } from "./profile.ts";

/** The doctor in a terminal: npm run doctor, which starts in doctor.mjs. */
const port = Number(process.env["PORT"] ?? 4317);
/** Asks the running copy, which knows more, or looks from outside. */
async function diagnose(online: boolean): Promise<Diagnosis> {
  const base = `http://127.0.0.1:${port}/api/`;
  const get = (path: string, session: string) =>
    fetch(base + path, {
      headers: { "x-nullpointer": session },
      signal: AbortSignal.timeout(60_000),
    });
  let taken = false;
  let old = false;
  try {
    const first = await get("session", "start");
    taken = true;
    const { session } = await first.json();
    const res = await get("doctor" + (online ? "?online=1" : ""), session);
    if (session && res.ok) return await res.json();
    // An older copy does not have a doctor, but it is NullPointer.
    if (session) {
      taken = false;
      old = true;
    }
  } catch {
    // Not running, or something else has the port.
  }
  const seen = await examine({ dir: profile(), online });
  if (old)
    seen.checks = seen.checks.map((c) =>
      c.id === "running"
        ? {
            ...c,
            light: "yellow",
            say: "running-old",
            command: "npm run local:restart",
          }
        : c,
    );
  if (taken)
    seen.checks.unshift({
      ...{ id: "port", group: "program", name: names.port, light: "red" },
      ...{ say: "port-taken", facts: String(port) },
    });
  return seen;
}
const paint = {
  red: "red",
  yellow: "yellow",
  green: "green",
  gray: "gray",
} as const;
export async function main(args: string[]) {
  const seen = await diagnose(args.includes("--online"));
  if (args.includes("--json")) console.log(JSON.stringify(seen, null, 2));
  else if (args.includes("--report")) console.log(redact(report(seen)));
  else {
    for (const [key, title] of Object.entries(groups)) {
      const mine = seen.checks.filter((c) => c.group === key);
      if (mine.length) console.log("\n" + styleText("bold", title));
      for (const c of mine) {
        const [what, todo] = findings[c.say] as string[];
        const facts = c.facts ? styleText("gray", ` (${c.facts})`) : "";
        // The word is there too, for those who cannot tell the colors apart.
        const dot = styleText(paint[c.light], "● " + lightNames[c.light]);
        console.log(`  ${dot}  ${c.name}: ${what}${facts}`);
        if (todo && c.light !== "green")
          console.log(`      → ${todo}${c.command ? "  " + c.command : ""}`);
      }
    }
    console.log(
      "\n" +
        counts(seen.checks)
          .map(([l, n]) => `${n} ${lightNames[l].toLowerCase()}`)
          .join(", ") +
        (seen.online
          ? ""
          : ". Add -- --online to look for updates and try your OpenRouter key") +
        ".",
    );
  }
  if (seen.checks.some((c) => c.light === "red")) process.exitCode = 1;
}
