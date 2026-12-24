import { signal } from "@angular/core";
import type { Settings } from "../contracts/index.ts";
import { api } from "./api";

/** One copy for every part of the page, so two of them never disagree. */
export const settings = signal<Settings | null>(null);
export const load = async () => {
  settings.set(await api<Settings>("settings"));
};
let saving: Promise<unknown> = Promise.resolve();
/**
 * Shown at once and sent in order, so quick changes do not undo each other.
 * False means it was refused, and the page shows what is really in effect.
 */
export function save(change: Partial<Settings>): Promise<boolean> {
  // Not every page has loaded them, and half a copy would mislead the others.
  settings.update((now) => now && { ...now, ...change });
  const done = saving.then(async () => {
    try {
      await api("settings", change);
      return true;
    } catch {
      await load().catch(() => {});
      return false;
    }
  });
  saving = done;
  return done;
}
