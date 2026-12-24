import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compare } from "./changes";
import { format, formats, type Change, type Format } from "./format";
import { markdown } from "./markdown";
function run(kind: Format, text: string, from: number, to = from) {
  const c = format(kind, text, from, to);
  const value = text.slice(0, c.from) + c.insert + text.slice(c.to);
  return { value, selected: value.slice(c.start, c.end) };
}
describe("editor formatting", () => {
  it("wraps, selects and unwraps text", () => {
    const on = run("bold", "a word", 2, 6);
    expect(on).toEqual({ value: "a **word**", selected: "word" });
    expect(run("bold", on.value, 4, 8).value).toBe("a word");
    expect(run("code", "", 0)).toEqual({ value: "`code`", selected: "code" });
    expect(run("link", "docs", 0, 4)).toEqual({
      value: "[docs](https://)",
      selected: "https://",
    });
  });
  it("works on whole lines and toggles lists", () => {
    const list = run("numbers", "x\none\ntwo", 3, 8);
    expect(list.value).toBe("x\n1. one\n2. two");
    expect(run("numbers", list.value, 3, 14).value).toBe("x\none\ntwo");
    expect(run("quote", "one", 1).value).toBe("> one");
  });
  it("fences code that already contains a fence", () =>
    expect(run("block", "```\na\n```", 0, 9).value).toBe(
      "````\n```\na\n```\n````\n",
    ));
});
describe("rendering", () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  it("shows saved images and never loads remote ones", () => {
    expect(markdown(`![a "b" <i>](/images/${id})`)).toContain(
      `<img src="/images/${id}" alt="a &quot;b&quot; &lt;i&gt;">`,
    );
    for (const url of ["https://example.com/x.png", "/images/../api/key"])
      expect(markdown(`![x](${url})`)).not.toContain("<img");
  });
  it("links to other questions and nowhere else on this site", () => {
    expect(markdown(`[Old](/q/${id})`)).toContain(`href="/q/${id}"`);
    for (const url of ["/api/shutdown", "/q/../api/key", "//evil.test"])
      expect(markdown(`[x](${url})`)).not.toContain("href");
  });
  it("colours named languages and escapes their content", () => {
    const html = markdown("```python\nx = '<b>'\n```");
    expect(html).toContain("hljs-string");
    expect(html).not.toContain("<b>");
    expect(markdown("```nonsense\n<b>\n```")).toContain("&lt;b&gt;");
  });
});
describe("showing changes", () => {
  const marked = (a: string, b: string) =>
    compare(a, b).map((p) => (p.added ? "+" : p.removed ? "-" : "") + p.value);
  it("marks words in a small edit and keeps a rewrite readable", () => {
    expect(marked("Version 1.24 on Debian", "Version 1.26 on Debian")).toEqual([
      "Version 1.",
      "-24",
      "+26",
      " on Debian",
    ]);
    expect(marked("python help pls", "How can I read three columns?")).toEqual([
      "-python help pls",
      "\n\n",
      "+How can I read three columns?",
    ]);
    expect(marked("", "New")).toEqual(["+New"]);
    expect(
      marked("Same start.", "Same start. And more words after it.")[0],
    ).toBe("Same start.");
  });
});
describe("the format buttons anywhere in any text", () => {
  const apply = (text: string, c: Change) =>
    text.slice(0, c.from) + c.insert + text.slice(c.to);
  it("work with the cursor before a line break at the very start", () => {
    const text = "\nabc";
    const change = format("heading", text, 0, 0);
    expect(apply(text, change)).toBe("## \nabc");
  });
  it("only ever add marks, and give a selection inside the new text", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...formats),
        fc.array(fc.constantFrom("a", " ", "\n", "*", "`", "- ", "1. ", "é"), {
          maxLength: 12,
        }),
        fc.nat(20),
        fc.nat(20),
        (kind, parts, x, y) => {
          const text = parts.join("");
          const [from, to] = [x, y]
            .map((n) => Math.min(n, text.length))
            .sort((a, b) => a - b) as [number, number];
          const change = format(kind, text, from, to);
          expect(change.from).toBeLessThanOrEqual(change.to);
          const after = apply(text, change);
          expect(change.start).toBeLessThanOrEqual(change.end);
          expect(change.end).toBeLessThanOrEqual(after.length);
          // No letter of the author's own is lost or doubled.
          const letters = (t: string) => t.replace(/[^é]/g, "").length;
          expect(letters(after)).toBe(letters(text));
        },
      ),
      { numRuns: 2000 },
    );
  });
});
