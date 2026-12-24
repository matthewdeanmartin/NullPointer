export const states = [
  "answered",
  "unanswered",
  "accepted",
  "verified",
  "unverified",
  "saved",
  "published",
  "draft",
  "submitted",
  "waiting",
  "duplicate",
  "closed",
  "deleted",
] as const;
export type State = (typeof states)[number];
export interface Query {
  words: string[];
  phrases: string[];
  /** Text to leave out, wherever it stands. */
  not: string[];
  /** Words to leave out, and only as whole words. */
  notWords: string[];
  tags: string[];
  notTags: string[];
  is: State[];
  notIs: State[];
  pointer?: string;
  type?: string;
  answers?: { op: string; n: number };
  /** Operators that look intended but are not understood. */
  problems: string[];
}
const token =
  /(?<not>-)?(?:\[(?<tag>[^\]\s]+)\]|"(?<phrase>[^"]+)"|(?<key>is|tag|pointer|type|answers):(?:"(?<quoted>[^"]*)"|(?<value>\S*))|(?<word>\S+))/giu;

export function parseQuery(text: string): Query {
  const q: Query = {
    words: [],
    phrases: [],
    not: [],
    notWords: [],
    tags: [],
    notTags: [],
    is: [],
    notIs: [],
    problems: [],
  };
  for (const match of text.matchAll(token)) {
    const g = match.groups!;
    const value = (g["quoted"] ?? g["value"] ?? "").toLowerCase();
    const key = g["key"]?.toLowerCase();
    if (g["tag"] || (key === "tag" && value))
      (g["not"] ? q.notTags : q.tags).push(g["tag"]?.toLowerCase() ?? value);
    else if (g["phrase"]) (g["not"] ? q.not : q.phrases).push(g["phrase"]);
    else if (key === "is" && (states as readonly string[]).includes(value))
      (g["not"] ? q.notIs : q.is).push(value as State);
    else if (key === "pointer" && value) q.pointer = value;
    else if (key === "type" && value) q.type = value;
    else if (key === "answers" && /^(>=|<=|>|<)?\d+$/.test(value))
      q.answers = {
        op: value.replace(/\d+/, "") || "=",
        n: Number(value.match(/\d+/)![0]),
      };
    else if (key) q.problems.push(match[0]);
    else {
      const word = g["word"]!;
      if (g["not"])
        (/^[\p{L}\p{N}]+$/u.test(word) ? q.notWords : q.not).push(word);
      else {
        const parts = word.match(/[\p{L}\p{N}]+/gu) ?? [];
        // "C++" and "F#" would become a search for one letter. Match them exactly.
        const bare = word.replace(/[?.,!;:]+$/, "");
        // A dash between words, or quotes still being typed, mean nothing.
        if (!parts.length && (bare.length < 2 || /^"+$/.test(bare))) continue;
        if (parts.join("").length <= 2 && /[^\p{L}\p{N}]/u.test(bare))
          q.phrases.push(bare);
        else q.words.push(...parts);
      }
    }
  }
  return q;
}
/** The word itself, and not a longer one that contains it. */
export const hasWord = (text: string, word: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "iu").test(text);
/** Letters without accents or case, as the search index sees them. */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** The start of a word, as the index finds it. */
export const hasStart = (text: string, start: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${plain(start)}`, "u").test(plain(text));
const common = new Set(
  (
    "a an and are as at be been but by can cannot could did do does doing for from get getting had has have how i if in into is it its me my no not of on or should so than that the their them then there these this to up us use using was we were what when where which while who why will with without would you your " +
    "al como con cual cuando de del donde el en es esta este la las lo los me mi no para pero por porque que se si sin son su un una uno y"
  ).split(" "),
);
/** Search stems for the words that carry a question's meaning. */
export function keywords(text: string, limit = 12) {
  const found = new Set<string>();
  for (const w of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (common.has(w) || w.length < 2) continue;
    const stem = w.length > 5 ? w.replace(/(ing|ed|es|s)$/, "") : w;
    found.add(w.length > 3 && stem === w ? w.replace(/s$/, "") : stem);
  }
  return [...found].slice(0, limit);
}
