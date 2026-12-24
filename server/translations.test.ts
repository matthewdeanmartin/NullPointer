import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { es } from "../client/translations.ts";
import { features } from "../client/features.ts";
import * as doctor from "../contracts/doctor.ts";
import { hats, voiceHats } from "../contracts/hats.ts";
import { closeReasons, kinds } from "../contracts/index.ts";
import { myBadges, voiceBadges } from "../contracts/reputation.ts";
import { criteria, questionReasons } from "../contracts/review.ts";
import { happenings } from "../contracts/timeline.ts";

/** Without this, a new sentence quietly stays English in the Spanish pages. */
it("has Spanish for everything the pages say", () => {
  const folder = new URL("../client/", import.meta.url);
  const said = new Set<string>();
  for (const name of readdirSync(folder)) {
    if (!/\.(ts|html)$/.test(name) || /\.spec\.|translations/.test(name))
      continue;
    const text = readFileSync(new URL(name, folder), "utf8");
    for (const [, call] of text.matchAll(
      /\bt\(((?:[^()"'`]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*)\)/g,
    ))
      for (const [, a, b] of call!.matchAll(
        /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g,
      ))
        said.add((a ?? b)!.replace(/\s+/g, " ").replace(/\\(.)/g, "$1"));
  }
  for (const f of features.flatMap(([group, items]) => [
    group,
    ...items.flatMap((i) => [i.name, i.how]),
  ]))
    said.add(f);
  for (const [name, how] of [...myBadges, ...voiceBadges])
    said.add(name).add(how);
  for (const s of Object.values(happenings)) said.add(s);
  for (const h of [...hats, ...voiceHats]) said.add(h.name).add(h.how);
  // Lists of words that a page goes through.
  for (const [file, list] of [
    ["glossary.ts", /^ {2}\[\n? *"([^"]+)",\s*"((?:[^"\\]|\\.)+)"/gm],
    ["workspace.ts", /^ {4}\[?(?:"?\w*"?[:,] )"([^"]+)"\]?,$/gm],
    ["journey.ts", /^ {2}\w+: "([^"]+)",$/gm],
  ] as const)
    for (const [, ...words] of readFileSync(
      new URL(file, folder),
      "utf8",
    ).matchAll(list))
      for (const w of words) if (w) said.add(w);
  for (const list of ["names", "groups", "lightNames", "heads"] as const)
    for (const s of Object.values(doctor[list])) said.add(s);
  for (const [what, todo] of Object.values(doctor.findings) as string[][]) {
    said.add(what!);
    if (todo) said.add(todo);
  }
  for (const s of kinds) said.add(s);
  for (const s of closeReasons) said.add("close-" + s);
  for (const s of questionReasons) said.add("question-" + s);
  for (const s of criteria) said.add("rubric-" + s);
  // Pieces of a longer key, or values that are compared and never shown.
  const ignored = new Set([
    ...["", "close-", "question-", "rubric-", "409", "429", "demo", "saved"],
    ...["moderator", "reviewer", "closer", "grader", "practice"],
    ...["configuration", "shutdown", "np-journey"],
  ]);
  expect([...said].filter((s) => !(s in es) && !ignored.has(s))).toEqual([]);
});
