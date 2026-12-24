/** What each thing is worth. Your own votes on your own posts earn nothing. */
export const worth = {
  question: 5,
  answer: 10,
  verified: 15,
  upvote: 10,
  downvote: -2,
  accepted: 15,
  // An outcome is evidence, so it moves more than a vote. Only the latest counts.
  worked: 25,
  partial: 5,
  failed: -10,
};
export const bountySizes = [25, 50, 100, 200];

/** What the scores, badges and queues are worked out from. Dates are UTC. */
export interface AnswerFact {
  id: string;
  /** The voice that wrote it. Empty for the author. */
  bot: string | null;
  author: string;
  vote: number;
  accepted: boolean;
  closed: boolean;
  created: string;
  /** Won with this answer. */
  bounty: number;
  /** Oldest first. */
  outcomes: { result: string; created: string }[];
}
/** Only questions that are not deleted. */
export interface QuestionFact {
  id: string;
  title: string;
  created: string;
  posted: boolean;
  waiting: boolean;
  duplicate: boolean;
  closed: boolean;
  /** Voices closed it, whatever happened later. */
  condemned: boolean;
  redeemed: boolean;
  tags: string[];
  /** Votes from voices. */
  upvotes: number;
  /** How many other questions turned out to be this one. */
  repeats: number;
  spent: number;
  /** Oldest first. */
  recalls: Recall[];
  answers: AnswerFact[];
}
export interface Recall {
  score: number;
  days: number;
  created: string;
}
export interface Stats {
  questions: number;
  verified: number;
  accepted: number;
  /** Answers the author wrote. */
  own: number;
  /** Votes from voices on the author's questions. */
  upvotes: number;
  /** Paid for bounties. */
  spent: number;
}
type Counts = Record<string, number>;
/** Without the names every object has, since "constructor" is a fair tag. */
const none = <T>(): Record<string, T> =>
  Object.create(null) as Record<string, T>;
export interface Standings {
  stats: Stats;
  /** By voice, then by voice and tag. */
  reputation: Counts;
  tagged: Record<string, Counts>;
  badges: { mine: Counts; voices: Record<string, Counts> };
}
/** Every badge, with how to earn it. The page shows them in this order. */
export const myBadges = [
  ["Curious", "Post a question."],
  ["Contributor", "Answer a question yourself."],
  ["Decisive", "Accept an answer."],
  ["Verified solution", "Record that an answer worked."],
  ["Good question", "Get a moderator's vote."],
  ["Rubber Duck", "Solve it yourself before any voice answers."],
  ["Necromancer", "Solve a question a year after asking it."],
  ["Groundhog Day", "Ask the same question three times."],
  ["Tumbleweed", "Leave a question without answers for 30 days."],
  ["Elephant", "Score 9 or more when answering from memory."],
  ["Patron", "Pay out a bounty."],
  ["Closed by Committee", "Have voices vote to close your question."],
  ["Redemption", "Improve a closed question until voices reopen it."],
] as const;
export const voiceBadges = [
  ["Nailed It", "The first try worked."],
  ["Comeback Kid", "An answer failed, was fixed and then worked."],
  ["Confidently Wrong", "You voted an answer up and it failed."],
  ["Bounty Hunter", "Won a bounty."],
  ["Specialist", "Earned 100 reputation in one tag."],
] as const;

const day = 86_400_000;
const at = (utc: string) => Date.parse(utc.replace(" ", "T") + "Z");
const latest = (a: AnswerFact) => a.outcomes.at(-1)?.result;
const works = (a: AnswerFact) => !a.closed && latest(a) === "worked";

export const myReputation = (s: Stats) =>
  Math.max(
    0,
    s.questions * worth.question +
      s.own * worth.answer +
      s.verified * worth.verified +
      s.upvotes * worth.upvote -
      s.spent,
  );
function points(a: AnswerFact) {
  const result = latest(a) as "worked" | "partial" | "failed" | undefined;
  const total =
    (a.vote > 0 ? worth.upvote : a.vote < 0 ? worth.downvote : 0) +
    (a.accepted ? worth.accepted : 0) +
    (result ? worth[result] : 0) +
    a.bounty;
  // Closing an answer takes away what it earned, but not what it cost.
  return a.closed ? Math.min(0, total) : total;
}
/** Counted afresh each time, so undoing something undoes its points. */
export function standings(
  questions: QuestionFact[],
  now = Date.now(),
): Standings {
  const posted = questions.filter((q) => q.posted);
  const all = questions.flatMap((q) => q.answers.map((a) => ({ q, a })));
  const reputation = none<number>();
  const tagged = none<Counts>();
  const voices = none<Counts>();
  const award = (bot: string, badge: string) => {
    const own = (voices[bot] ??= none());
    own[badge] = (own[badge] ?? 0) + 1;
  };
  for (const { q, a } of all) {
    if (!a.bot) continue;
    const n = points(a);
    reputation[a.bot] = (reputation[a.bot] ?? 0) + n;
    const tags = (tagged[a.bot] ??= none());
    for (const t of q.tags) tags[t] = (tags[t] ?? 0) + n;
    const results = a.outcomes.map((o) => o.result);
    if (results[0] === "worked" && works(a)) award(a.bot, "Nailed It");
    if (results.includes("failed") && works(a)) award(a.bot, "Comeback Kid");
    if (a.vote > 0 && latest(a) === "failed") award(a.bot, "Confidently Wrong");
    if (a.bounty) award(a.bot, "Bounty Hunter");
  }
  for (const [bot, n] of Object.entries(reputation))
    reputation[bot] = Math.max(0, n);
  for (const [bot, tags] of Object.entries(tagged)) {
    const earned = Object.entries(tags).filter(([, n]) => n > 0);
    tagged[bot] = Object.assign(none<number>(), Object.fromEntries(earned));
    for (const [, n] of earned) if (n >= 100) award(bot, "Specialist");
  }
  const count = (test: (q: QuestionFact) => unknown) =>
    posted.filter(test).length;
  const sum = (of: (q: QuestionFact) => number) =>
    questions.reduce((n, q) => n + of(q), 0);
  const stats = {
    questions: posted.length,
    verified: count((q) => q.answers.some(works)),
    accepted: count((q) => q.answers.some((a) => a.accepted)),
    own: all.filter(({ a }) => !a.bot && !a.closed).length,
    upvotes: sum((q) => q.upvotes),
    spent: sum((q) => q.spent),
  };
  const mine: Counts = {
    Curious: stats.questions,
    Contributor: stats.own,
    Decisive: stats.accepted,
    "Verified solution": stats.verified,
    "Good question": stats.upvotes,
    "Rubber Duck": count((q) => {
      const first = q.answers.find((a) => a.bot);
      return q.answers.some(
        (a) => !a.bot && works(a) && (!first || a.created < first.created),
      );
    }),
    Necromancer: count((q) => {
      const solved = q.answers
        .filter((a) => !a.closed)
        .flatMap((a) => a.outcomes)
        .filter((o) => o.result === "worked")
        .map((o) => at(o.created));
      return solved.length && Math.min(...solved) - at(q.created) >= 365 * day;
    }),
    "Groundhog Day": count((q) => q.repeats >= 2),
    Tumbleweed: count(
      (q) => !q.answers.length && now - at(q.created) >= 30 * day,
    ),
    Elephant: sum((q) => q.recalls.filter((r) => r.score >= 9).length),
    Patron: count((q) => q.answers.some((a) => a.bounty)),
    "Closed by Committee": count((q) => q.condemned),
    Redemption: count((q) => q.redeemed),
  };
  return { stats, reputation, tagged, badges: { mine, voices } };
}

const first = 7;
const last = 365;
const steps = [first, 30, 90, 180, last];
/** Days until a question comes back. Good recall earns a longer rest. */
export function rest(score: number, before?: number) {
  if (score < 5) return first;
  if (score < 8) return before ?? first;
  return steps.find((d) => d > (before ?? 0)) ?? last;
}
export interface Queues {
  /** Verified questions to answer again from memory. */
  recall: { id: string; title: string }[];
  /** Questions where a voice asked for something. */
  waiting: { id: string; title: string }[];
  /** Closed questions that an edit could bring back. */
  closed: { id: string; title: string }[];
  /** Answers with no recorded outcome. */
  untried: { id: string; title: string; answer: string; author: string }[];
  /** When the next one comes back, if none is due. */
  next: string | null;
}
export function queues(questions: QuestionFact[], now = Date.now()): Queues {
  const open = questions.filter((q) => q.posted && !q.duplicate);
  const due = open
    .filter((q) => q.answers.some(works))
    .map((q) => {
      const recent = q.recalls.at(-1);
      const solved = q.answers
        .filter(works)
        .map((a) => at(a.outcomes.at(-1)!.created));
      const from = recent ? at(recent.created) : Math.min(...solved);
      const when = from + (recent?.days ?? first) * day;
      return { id: q.id, title: q.title, when };
    })
    .sort((a, b) => a.when - b.when);
  const brief = ({ id, title }: { id: string; title: string }) => ({
    id,
    title,
  });
  const later = due.find((d) => d.when > now);
  return {
    recall: due.filter((d) => d.when <= now).map(brief),
    waiting: open.filter((q) => q.waiting).map(brief),
    closed: open.filter((q) => q.closed).map(brief),
    untried: open
      .filter((q) => !q.answers.some(works))
      .flatMap((q) =>
        q.answers
          .filter((a) => a.bot && !a.closed && !a.outcomes.length)
          .map((a) => ({ ...brief(q), answer: a.id, author: a.author })),
      ),
    next: later
      ? new Date(later.when).toISOString().slice(0, 19).replace("T", " ")
      : null,
  };
}
