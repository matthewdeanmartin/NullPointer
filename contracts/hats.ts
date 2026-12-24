import type { QuestionFact } from "./reputation.ts";

/** RoHATSu: from Bodhi Day, December 8, to January 6. */
export function season(now = new Date()) {
  const [month, date] = [now.getMonth() + 1, now.getDate()];
  if ((month === 12 && date >= 8) || (month === 1 && date <= 6)) return "hats";
  return month === 4 && date === 1 ? "retro" : "";
}
/** UTC text dates, like the database. Null outside the season. */
export function seasonDates(now = new Date()) {
  const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const text = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
  return {
    from: text(new Date(year, 11, 8)),
    to: text(new Date(year + 1, 0, 7)),
  };
}
export const shapes = [
  ...["santa", "beanie", "top", "party", "wizard", "chef"],
  ...["crown", "cowboy", "hardhat", "propeller", "beret", "jester"],
  ...["graduate", "halo"],
] as const;
export type Shape = (typeof shapes)[number];
export interface Hat {
  name: string;
  how: string;
  shape: Shape;
}
/** How to earn each one. A secret hat keeps its hint until someone has it. */
export const hats: (Hat & { secret?: boolean })[] = [
  ...[{ name: "Just Showed Up", how: "Be here.", shape: "santa" as const }],
  { name: "Cold Start", how: "Post a question.", shape: "beanie" },
  { name: "Self-Help Section", how: "Answer a question.", shape: "graduate" },
  {
    name: "It Works on My Machine",
    how: "Record that an answer worked.",
    shape: "hardhat",
  },
  {
    name: "Back to the Drawing Board",
    how: "Record that an answer failed.",
    shape: "propeller",
  },
  {
    name: "Good Taste",
    how: "Accept two answers to one question.",
    shape: "chef",
  },
  {
    name: "Total Recall",
    how: "Score 9 or more from memory.",
    shape: "wizard",
  },
  { name: "Big Spender", how: "Offer a bounty.", shape: "top" },
  { name: "Dear Diary", how: "Write a post.", shape: "beret" },
  {
    name: "Night Owl",
    how: "Ask something between midnight and 5 a.m.",
    shape: "halo",
    secret: true,
  },
  {
    name: "Resolution",
    how: "Do something here on January 1.",
    shape: "party",
    secret: true,
  },
  {
    name: "Hat Trick",
    how: "Post three questions on one day.",
    shape: "jester",
    secret: true,
  },
];
export const voiceHats: Hat[] = [
  { name: "Helping Hand", how: "Answer something.", shape: "santa" },
  { name: "Warm Welcome", how: "Get a vote.", shape: "beanie" },
  { name: "Chosen One", how: "Have an answer accepted.", shape: "crown" },
  {
    name: "Tried and True",
    how: "Write an answer that worked.",
    shape: "cowboy",
  },
  {
    name: "Lump of Coal",
    how: "Write an answer that failed.",
    shape: "propeller",
  },
];
export interface HatRack {
  mine: string[];
  voices: Record<string, string[]>;
}
/** Hats come from what really happened during the season, so none are stored. */
export function earnedHats(
  questions: QuestionFact[],
  articles: { created: string; posted: number }[],
  now = new Date(),
): HatRack {
  const { from, to } = seasonDates(now);
  const during = (at: string) => at >= from && at < to;
  const local = (at: string) => new Date(at.replace(" ", "T") + "Z");
  const mine = new Set<string>(["Just Showed Up"]);
  const voices: Record<string, Set<string>> = {};
  const days = new Map<string, number>();
  const act = (at: string) => {
    const d = local(at);
    if (d.getMonth() === 0 && d.getDate() === 1) mine.add("Resolution");
  };
  for (const q of questions) {
    if (q.posted && during(q.created)) {
      mine.add("Cold Start");
      act(q.created);
      const d = local(q.created);
      if (d.getHours() < 5) mine.add("Night Owl");
      const day = d.toDateString();
      days.set(day, (days.get(day) ?? 0) + 1);
      if (q.spent) mine.add("Big Spender");
    }
    for (const r of q.recalls)
      if (during(r.created) && r.score >= 9) mine.add("Total Recall");
    if (q.answers.filter((a) => a.accepted && during(a.created)).length >= 2)
      mine.add("Good Taste");
    for (const a of q.answers) {
      const give = (hat: string) => {
        if (a.bot) (voices[a.bot] ??= new Set()).add(hat);
      };
      for (const o of a.outcomes.filter((o) => during(o.created))) {
        act(o.created);
        if (o.result === "worked") {
          mine.add("It Works on My Machine");
          give("Tried and True");
        }
        if (o.result === "failed") {
          mine.add("Back to the Drawing Board");
          give("Lump of Coal");
        }
      }
      if (!during(a.created) || a.closed) continue;
      if (!a.bot) mine.add("Self-Help Section");
      give("Helping Hand");
      if (a.vote > 0) give("Warm Welcome");
      if (a.accepted) give("Chosen One");
    }
  }
  if ([...days.values()].some((n) => n >= 3)) mine.add("Hat Trick");
  if (articles.some((a) => a.posted && during(a.created)))
    mine.add("Dear Diary");
  const order = (all: Hat[], own: Set<string>) =>
    all.map((h) => h.name).filter((n) => own.has(n));
  return {
    mine: order(hats, mine),
    voices: Object.fromEntries(
      Object.entries(voices).map(([bot, own]) => [bot, order(voiceHats, own)]),
    ),
  };
}
