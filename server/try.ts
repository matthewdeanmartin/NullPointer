import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";

/**
 * Runs JavaScript for a voice. This is a separate JavaScript engine inside
 * WebAssembly: it has no files, network, process or modules to reach, only the
 * language itself. A runaway loop ends with the deadline.
 */
let engine: QuickJSWASMModule | undefined;
export const ready = async () => {
  engine ??= await newQuickJSWASMModuleFromVariant(variant);
};
const limit = { ms: 1000, bytes: 32 * 1024 * 1024, letters: 4000 };

/** Timers run in order without waiting, so time costs nothing. */
const prelude = `(() => {
  const show = (v, deep) => {
    if (typeof v === "string") return deep ? JSON.stringify(v) : v;
    if (typeof v === "bigint") return v + "n";
    if (typeof v === "function") return "[Function " + (v.name || "anonymous") + "]";
    if (v instanceof Error) return String(v);
    if (v instanceof Map) return "Map " + show([...v], 1);
    if (v instanceof Set) return "Set " + show([...v], 1);
    if (typeof v !== "object" || v === null) return String(v);
    try {
      return JSON.stringify(v, (k, x) =>
        typeof x === "bigint" ? x + "n" : x instanceof Map || x instanceof Set ? show(x, 1) : x === undefined ? null : x);
    } catch { return "[Circular]"; }
  };
  const print = (...v) => __print(v.map((x) => show(x)).join(" "));
  globalThis.console = { log: print, info: print, debug: print, warn: print, error: print, table: print, dir: print };
  let clock = 0, last = 0;
  const timers = new Map();
  globalThis.setTimeout = (fn, ms = 0, ...args) => (timers.set(++last, { at: clock + Math.max(0, +ms || 0), fn, args }), last);
  globalThis.setInterval = (fn, ms = 0, ...args) => (timers.set(++last, { at: clock + Math.max(1, +ms || 1), every: Math.max(1, +ms || 1), fn, args }), last);
  globalThis.clearTimeout = globalThis.clearInterval = (id) => void timers.delete(id);
  globalThis.__tick = () => {
    const next = [...timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
    if (!next) return false;
    const [id, t] = next;
    clock = t.at;
    if (t.every) t.at += t.every; else timers.delete(id);
    t.fn(...t.args);
    return true;
  };
})()`;
export interface Tried {
  output: string;
  error?: string;
}
export function tryJs(code: string): Tried {
  if (!engine) return { output: "", error: "Not ready yet." };
  const runtime = engine.newRuntime();
  runtime.setMemoryLimit(limit.bytes);
  runtime.setMaxStackSize(256 * 1024);
  const end = Date.now() + limit.ms;
  runtime.setInterruptHandler(() => Date.now() > end);
  const vm = runtime.newContext();
  let output = "";
  let error: string | undefined;
  const fail = (e: any) => {
    error ??=
      Date.now() > end
        ? "Stopped after one second."
        : String(e?.message ? `${e.name ?? "Error"}: ${e.message}` : e).slice(
            0,
            500,
          );
  };
  /** Evaluates, and turns anything thrown into an error message. */
  const run = (source: string) => {
    const result = vm.evalCode(source, "snippet.js");
    if (result.error) {
      fail(vm.dump(result.error));
      result.error.dispose();
      return undefined;
    }
    const value: unknown = vm.dump(result.value);
    result.value.dispose();
    return value;
  };
  const jobs = () => {
    const result = runtime.executePendingJobs();
    if (result.error) {
      fail(vm.dump(result.error));
      result.error.dispose();
    }
  };
  try {
    const print = vm.newFunction("__print", (text) => {
      if (output.length < limit.letters) output += vm.getString(text) + "\n";
    });
    vm.setProp(vm.global, "__print", print);
    print.dispose();
    run(prelude);
    // A failure inside the async wrapper arrives as a rejected promise.
    run(
      `globalThis.__failed = undefined;
       (async () => {\n${code}\n})().catch((e) => { __failed = e instanceof Error ? e.name + ": " + e.message : String(e); });0`,
    );
    jobs();
    while (!error && Date.now() < end && run("__tick()") === true) jobs();
    if (Date.now() >= end) fail("");
    const failed = error ? undefined : run("__failed");
    if (typeof failed === "string") error = failed.slice(0, 500);
  } catch (e) {
    fail(e);
  } finally {
    try {
      vm.dispose();
      runtime.dispose();
    } catch {
      // A context stopped halfway can refuse to tidy up. Its memory is capped.
      engine = undefined;
      void ready();
    }
  }
  return {
    output: output.slice(0, limit.letters),
    ...(error === undefined ? {} : { error }),
  };
}
