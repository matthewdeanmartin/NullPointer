import { readFileSync } from "node:fs";

/**
 * CHANGELOG.md is the only place the version is written. kaclm adds the heading
 * when it prepares a release, and every build reads it from there.
 */
export function released(changelog: string) {
  const heading =
    /^## \[(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\] - \d{4}-\d{2}-\d{2}\s*$/m;
  return heading.exec(changelog)?.[1] ?? "0.0.0";
}
/** Stops a release whose tag, changelog and files do not agree. */
export function mismatches(tag: string, changelog: string, names: string[]) {
  const version = released(changelog);
  return [
    ...(tag === "v" + version
      ? []
      : [`the tag is ${tag}, but the changelog says ${version}`]),
    ...(names.length ? [] : ["there are no installers"]),
    ...names
      .filter(
        (n) => !new RegExp(`[_-]${version.replaceAll(".", "\\.")}[_-]`).test(n),
      )
      .map((n) => `${n} is not version ${version}`),
  ];
}
if (import.meta.main) {
  const [tag, changelog, ...names] = process.argv.slice(2);
  if (!tag || !changelog)
    throw Error("Usage: version.ts TAG CHANGELOG [INSTALLER...]");
  const problems = mismatches(tag, readFileSync(changelog, "utf8"), names);
  if (problems.length) throw Error(problems.join("\n"));
  console.log("Tag, changelog and installers agree on", tag);
}
