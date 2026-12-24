import type { Type } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  simulator,
  type Post,
  type Summary,
  type Thread,
} from "../contracts/index.ts";
import { noClosing, noPeers, usualLimits } from "../contracts/review.ts";
import { pattern, robot } from "./avatar";
import { compare } from "./changes";
import { Peers } from "./peers";
import { issueAddress, ProblemReport } from "./report";
import { Review } from "./review";
import { Snippets } from "./snippets";
import { Workspace } from "./workspace";
import { Component } from "@angular/core";

afterEach(() => {
  vi.unstubAllGlobals();
});
type Handler = (body: any) => unknown;
/** Plays the server. A missing route fails the way a real one would. */
function serve(routes: Record<string, unknown>) {
  const sent: [string, any][] = [];
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("/api/", "").replace(/\?.*/, "");
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    if (body) sent.push([path, body]);
    if (path === "session") return Response.json({ session: "test" });
    if (!(path in routes)) return new Response("{}", { status: 409 });
    const route = routes[path];
    return Response.json(
      typeof route === "function" ? await (route as Handler)(body) : route,
    );
  });
  return sent;
}
function show<T>(component: Type<T>, inputs: Record<string, unknown> = {}) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(inputs))
    fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  const page = fixture.nativeElement as HTMLElement;
  return {
    it: fixture.componentInstance,
    page,
    settled: async (text: string) => {
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(page.textContent).toContain(text);
      });
    },
    press: (name: string) => {
      const button = [...page.querySelectorAll("button")].find(
        (b) => b.textContent.trim() === name,
      );
      expect(button, name).toBeTruthy();
      button!.click();
      fixture.detectChanges();
    },
  };
}

describe("changes", () => {
  it("marks words in a small edit and shows a rewrite whole", () => {
    const of = (a: string, b: string) =>
      compare(a, b).map((p) => [
        p.added ? "+" : p.removed ? "-" : "=",
        p.value.trim(),
      ]);
    expect(of("Raise worker limits now", "Raise process limits now")).toEqual([
      ...[
        ["=", "Raise"],
        ["-", "worker"],
        ["+", "process"],
      ],
      ["=", "limits now"],
    ]);
    expect(of("Old words here", "Nothing shared at all")).toEqual([
      ...[
        ["-", "Old words here"],
        ["=", ""],
        ["+", "Nothing shared at all"],
      ],
    ]);
    expect(of("", "New")).toEqual([["+", "New"]]);
  });
});
describe("peer settings", () => {
  it("does not undo one quick change with the next, and recovers from a refusal", async () => {
    let saved = { peer: noPeers, closing: noClosing, limits: usualLimits };
    let slow: () => void = () => {};
    let refuse = false;
    const sent = serve({
      settings: async (body: any) => {
        if (!body) return saved;
        if (refuse) throw Error("refused");
        await new Promise<void>((done) => (slow = done));
        return (saved = { ...saved, ...body });
      },
    });
    const { it: box, settled } = show(Peers, { voices: [simulator] });
    await settled("When");
    // Both before the first one is answered.
    box.save({ peer: { mode: "auto" } });
    box.save({ peer: { voices: ["practice"] } });
    await vi.waitFor(() => {
      slow();
      expect(sent).toHaveLength(2);
    });
    await vi.waitFor(() => {
      slow();
      expect(saved.peer).toEqual({
        ...{ mode: "auto", voices: ["practice"], comment: false },
        apps: false,
      });
    });
    await settled("Saved");
    refuse = true;
    box.save({ peer: { mode: "off" } });
    await settled("Could not save");
    // Shows what is really in effect, not what was wished for.
    await vi.waitFor(() => {
      expect(box.settings()!.peer.mode).toBe("auto");
    });
  });
  it("takes two steps before a subscription works by itself", async () => {
    const claude = { ...simulator, id: "claude", provider: "claude" as const };
    const peer = { ...noPeers, mode: "auto", voices: ["claude"] };
    let settings = { peer, closing: noClosing, limits: usualLimits };
    const sent = serve({
      settings: (body: any) => (settings = { ...settings, ...body }),
    });
    const { settled, press, page } = show(Peers, { voices: [claude] });
    await settled("wait until you ask");
    press("Let them start by themselves…");
    const go = () =>
      [...page.querySelectorAll("button")].find(
        (b) => b.textContent.trim() === "Let them start by themselves",
      )!;
    expect(go().disabled).toBe(true);
    const read = page.querySelector<HTMLInputElement>(".warning input")!;
    read.click();
    await vi.waitFor(() => {
      expect(go().disabled).toBe(false);
    });
    expect(sent).toEqual([]);
    press("Let them start by themselves");
    await settled("review each new answer by themselves");
    expect(sent.at(-1)![1].peer.apps).toBe(true);
  });
  it("stops at five and forgets voices that are gone", () => {
    serve({
      settings: { peer: noPeers, closing: noClosing, limits: usualLimits },
    });
    const { it: box } = show(Peers, { voices: [simulator] });
    expect(box.full(["a", "b", "c", "d", "e"], "f")).toBe(true);
    expect(box.full(["a", "b", "c", "d", "e"], "e")).toBe(false);
    expect(box.toggled(["gone"], "practice")).toEqual(["practice"]);
    expect(box.toggled(["practice"], "practice")).toEqual([]);
  });
});
const post = (p: Partial<Post>): Post => ({
  ...{ id: "a", parent: null, type: "answer", author: "Pat", version: 1 },
  ...{ body: "Text", created: "2026-01-01 00:00:00", run: "r", bot: "pat" },
  ...{ history: [], vote: 0, deleted: null, closed: null, closed_note: "" },
  accepted: 0,
  ...p,
});
const thread = (t: Partial<Thread>) =>
  ({
    ...{ id: "q", title: "Q", body: "", tags: [], version: 1, posts: [] },
    ...{ outcomes: [], runs: [], recalls: [], peers: [], bounties: [] },
    ...t,
  }) as unknown as Thread;
describe("review", () => {
  it("hides the answer until you have tried, then keeps your score", async () => {
    const q = thread({
      ...{ title: "What locks?", posts: [post({ body: "Use WAL" })] },
      outcomes: [
        {
          answer: "a",
          result: "worked",
          environment: "",
          note: "",
          created: "",
        },
      ],
    });
    const empty = { recall: [], waiting: [], untried: [], closed: [] };
    let due = [{ id: "q", title: "What locks?" }];
    const sent = serve({
      review: () => ({ ...empty, recall: due, next: "2026-03-01 00:00:00" }),
      "q/q": q,
      "q/q/recall": () => ((due = []), q),
    });
    const { it: page, settled, press, page: el } = show(Review);
    await settled("What locks?");
    expect(el.textContent).not.toContain("Use WAL");
    page.attempt = "WAL mode";
    await settled("Answer it from memory");
    page.shown.set(true);
    await settled("Use WAL");
    press("Partly");
    await settled("The next one comes back on");
    expect(sent).toContainEqual([
      ...["q/q/recall", { attempt: "WAL mode", score: 6 }],
    ]);
  });
});
describe("pictures", () => {
  it("are always the same for the same name, and never empty", () => {
    expect(robot("claude")).toEqual(robot("claude"));
    const known = ["claude", "codex", "ollama", "practice"].map((id) =>
      JSON.stringify(robot(id)),
    );
    expect(new Set(known).size).toBe(4);
    for (let i = 0; i < 300; i++) expect(pattern("p" + i).d).not.toBe("");
  });
});
describe("reporting a problem", () => {
  const params = (url: string) => new URL(url).searchParams;
  const good = "[Good] Node.js: Fine.\n".repeat(400);
  const bad = "[Broken] Database: The database is damaged.";
  it("fills in the form, and drops good news before it drops bad", () => {
    const short = params(issueAddress("It broke\nbadly", bad)!);
    expect(short.get("template")).toBe("bug.yml");
    expect(short.get("title")).toBe("It broke");
    expect(short.get("what")).toBe("It broke\nbadly");
    expect(short.get("report")).toBe(bad);
    const long = issueAddress("It broke", good + bad)!;
    expect(long.length).toBeLessThanOrEqual(7500);
    expect(params(long).get("report")).toContain("The database is damaged.");
    expect(params(long).get("report")).not.toContain("[Good]");
    // Then the page offers to copy it instead.
    expect(issueAddress("x".repeat(9000), bad)).toBeUndefined();
  });
  it("shows everything, takes private things out and can be cancelled", async () => {
    const {
      page,
      settled,
      press,
      it: box,
    } = show(ProblemReport, {
      seen: {
        ...{ at: "2026-12-24", online: false },
        checks: [
          {
            ...{ id: "turns", group: "voices", light: "yellow" },
            ...{ name: "Latest turns", say: "turns-failed" },
            facts: "me@example.com said sk-abcdefgh12345678, Codex 0.180.0",
          },
        ],
      },
    });
    await settled("Report a problem");
    const shown = () => box.text();
    expect(shown()).toContain("Codex 0.180.0");
    expect(shown()).not.toMatch(/example\.com|sk-abc/);
    const href = () => page.querySelector<HTMLAnchorElement>("a.primary")!.href;
    expect(params(href()).get("report")).toBe(shown());
    // What the author adds is theirs, but it warns.
    box.what.set("Write to me@example.com");
    await settled("Everyone will be able to read it");
    let closed = false;
    box.closed.subscribe(() => (closed = true));
    press("Cancel");
    expect(closed).toBe(true);
  });
});
describe("snippets", () => {
  @Component({
    selector: "np-host",
    imports: [Snippets],
    template: `<div [npText]="text"></div>`,
  })
  class Host {
    text = "```js\n1\n```\n\n```python\n2\n```\n\n<img src=x onerror=alert(1)>";
  }
  it("offers to run JavaScript only, and runs nothing by itself", () => {
    const { page } = show(Host);
    const run = [...page.querySelectorAll("button")];
    expect(run.map((b) => b.textContent)).toEqual(["Run"]);
    expect(document.querySelector("iframe")).toBeNull();
    // Written HTML stays text.
    expect(page.querySelector("img")).toBeNull();
    run[0]!.click();
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(run[0]!.textContent).toBe("Stop");
    run[0]!.click();
    expect(document.querySelector("iframe")).toBeNull();
    expect(page.textContent).toContain("No output");
  });
});
describe("the list and the thread", () => {
  const item = (id: string, s: Partial<Summary>) =>
    ({
      ...{
        id,
        title: id,
        body: "",
        pointer: "P",
        tags: [],
        status: "submitted",
      },
      ...{ count: 0, score: 0, updated: "", created: "", viewed: null },
      ...s,
    }) as unknown as Summary;
  async function workspace(more: Record<string, unknown> = {}) {
    const following = { watched: ["css"], ignored: ["git"] };
    const sent = serve({
      ...more,
      account: {
        ...{ profiles: [simulator], answering: ["practice"], inbox: [] },
        ...{ stats: {}, reputation: {}, tagged: {} },
        badges: { mine: {}, voices: {} },
      },
      archive: {
        ...{ items: [], tags: [], pointers: [], following },
      },
    });
    const shown = show(Workspace);
    await vi.waitFor(() => {
      expect(shown.it.loaded()).toBe(true);
    });
    return Object.assign(shown.it, { sent });
  }
  it("keeps a watched tag when another is ignored right after", async () => {
    let following = { watched: ["css"], ignored: ["git"] };
    const w = await workspace({
      settings: async (body?: { following: typeof following }) => {
        // Slow enough that the second click comes before the first answer.
        await new Promise((done) => setTimeout(done, 30));
        if (body) ({ following } = body);
        return { following };
      },
    });
    w.followTag("sql", "watched");
    w.followTag("cobol", "ignored");
    const both = { watched: ["css", "sql"], ignored: ["git", "cobol"] };
    await vi.waitFor(() => {
      expect(w.sent.filter(([path]) => path === "settings")).toHaveLength(2);
      expect(following).toEqual(both);
    });
    expect(w.following).toEqual(both);
  });
  it("hides ignored tags from the plain list only", async () => {
    const w = await workspace();
    w.items = [
      ...[item("a", { tags: ["css", "git"] }), item("b", { tags: ["git"] })],
      item("c", { score: 3 }),
    ];
    const ids = () => w.filtered.map((q) => q.id);
    // Watching wins over ignoring.
    expect(ids()).toEqual(["a", "c"]);
    expect(w.ignoredCount).toBe(1);
    w.search.term = "x";
    expect(ids()).toEqual(["a", "b", "c"]);
    w.search.term = "";
    w.search.sort = "votes";
    expect(ids()[0]).toBe("c");
    w.search.sort = "";
    w.search.filter = "watched";
    expect(ids()).toEqual(["a"]);
    w.search.filter = "all";
  });
  it("puts what worked first and closed answers last", async () => {
    const w = await workspace();
    const result = (answer: string, result: string) => ({
      ...{ answer, result, environment: "", note: "", created: "" },
    });
    w.current.set(
      thread({
        posts: [
          post({ id: "failed", vote: 1 }),
          post({ id: "closed", vote: 1, closed: "wrong" }),
          ...[post({ id: "plain" }), post({ id: "liked", vote: 1 })],
          ...[post({ id: "accepted", accepted: 1 }), post({ id: "worked" })],
        ],
        outcomes: [result("failed", "failed"), result("worked", "worked")],
      }),
    );
    const order = () => w.answers.map((p) => p.id);
    expect(order()).toEqual([
      ...["worked", "accepted", "liked", "plain", "failed", "closed"],
    ]);
    for (const sort of ["newest", "oldest"]) {
      w.answerSort = sort;
      expect(order().at(-1)).toBe("closed");
    }
    // Sorting never renumbers an answer.
    expect(w.number(w.answers.at(-1)!)).toBe(2);
    expect(w.judgeable.map((p) => p.id)).not.toContain("closed");
    w.current.set(null);
  });
});
