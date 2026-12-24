export const formats = [
  "bold",
  "italic",
  "code",
  "block",
  "link",
  "quote",
  "bullets",
  "numbers",
  "heading",
] as const;
export type Format = (typeof formats)[number];
/** Replace text[from, to) with insert, then select [start, end). */
export interface Change {
  from: number;
  to: number;
  insert: string;
  start: number;
  end: number;
}
const wraps: Partial<Record<Format, [string, string]>> = {
  bold: ["**", "bold text"],
  italic: ["_", "emphasized text"],
  code: ["`", "code"],
};
export function format(
  kind: Format,
  text: string,
  from: number,
  to: number,
): Change {
  const chosen = text.slice(from, to);
  const wrap = wraps[kind];
  if (wrap) {
    const [mark, sample] = wrap;
    const n = mark.length;
    if (
      chosen &&
      text.slice(from - n, from) === mark &&
      text.slice(to, to + n) === mark
    )
      return {
        from: from - n,
        to: to + n,
        insert: chosen,
        start: from - n,
        end: to - n,
      };
    const inner = chosen || sample;
    return {
      from,
      to,
      insert: mark + inner + mark,
      start: from + n,
      end: from + n + inner.length,
    };
  }
  if (kind === "link") {
    const label = chosen || "link text";
    const at = from + label.length + 3;
    return {
      from,
      to,
      insert: `[${label}](https://)`,
      start: at,
      end: at + "https://".length,
    };
  }
  // The rest work on whole lines.
  // Looking back from the start would find a line break at the start itself.
  const first = from ? text.lastIndexOf("\n", from - 1) + 1 : 0;
  const next = text.indexOf("\n", to);
  const last = next < 0 ? text.length : next;
  const lines = text.slice(first, last).split("\n");
  if (kind === "block") {
    const before = first && text[first - 2] !== "\n" ? "\n" : "";
    const body = lines.join("\n") || "code";
    // Longer than any fence already inside, so the block cannot end early.
    const fence = "`".repeat(
      Math.max(3, ...(body.match(/`{3,}/g) ?? []).map((f) => f.length + 1)),
    );
    const start = first + before.length + fence.length;
    return {
      from: first,
      to: last,
      insert: `${before}${fence}\n${body}\n${fence}\n`,
      // Ready for a language name.
      start,
      end: start,
    };
  }
  const mark = { quote: "> ", bullets: "- ", numbers: "1. ", heading: "## " }[
    kind as "quote"
  ];
  const old = kind === "numbers" ? /^\d+\. / : new RegExp("^" + mark);
  const on = lines.every((l) => old.test(l));
  const insert = lines
    .map((l, i) =>
      on ? l.replace(old, "") : (kind === "numbers" ? `${i + 1}. ` : mark) + l,
    )
    .join("\n");
  return {
    from: first,
    to: last,
    insert,
    start: chosen ? first : first + insert.length,
    end: first + insert.length,
  };
}
