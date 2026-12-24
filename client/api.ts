import { signal } from "@angular/core";
import { apiVersion } from "../contracts/index.ts";

/** The public demo swaps this file for client/demo/api.ts. */
export const demo: boolean = false;
export const reset = () => {};
export const imageSource = (url: string) => url;
export const pageAddress = (url: string) => url;

/** Pages load from disk, so an update can leave an older server running. */
export const outdated = signal(false);
/** Windows keeps the site running, so it can be restarted but not stopped here. */
export const service = signal(false);
/** The app's version when this window is the desktop app. */
export const desktop = signal("");
let session = "";
export async function api<T = any>(
  path: string,
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (!session) session = await apiSession();
  const res = await fetch("/api/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: { "x-nullpointer": session, "content-type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  if (!res.ok) throw Error(String(res.status));
  if (path.startsWith("events/")) {
    await res.text();
    return undefined as T;
  }
  return res.json();
}
async function apiSession() {
  const res = await fetch("/api/session", {
    headers: { "x-nullpointer": "start" },
  });
  const data = await res.json();
  outdated.set(data.version !== apiVersion);
  service.set(Boolean(data.service));
  desktop.set(data.desktop ?? "");
  return data.session;
}
export async function upload(image: Blob): Promise<string> {
  if (!session) session = await apiSession();
  const res = await fetch("/api/images", {
    method: "POST",
    headers: { "x-nullpointer": session, "content-type": image.type },
    // WebKitGTK crashes the page if a Blob goes to the desktop app's address.
    body: await image.arrayBuffer(),
  });
  if (!res.ok) throw Error(String(res.status));
  return (await res.json()).url;
}
