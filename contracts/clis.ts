/** Vendor apps on this computer, which run on the author's own plan. */
export const clis = ["claude", "codex"] as const;
export type CliName = (typeof clis)[number];
export const isCli = (p: string): p is CliName =>
  (clis as readonly string[]).includes(p);
