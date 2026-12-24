import { z } from "zod";

/** Who the author is, in their own words. Private until they publish it. */
export const stops = ["job", "project", "school", "talk", "moment"] as const;
const line = z.string().trim().max(200);
/** A year, or a year and month. */
const when = z
  .string()
  .trim()
  .regex(/^(\d{4}(-(0[1-9]|1[0-2]))?)?$/);
const link = z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(500)]);
export const stop = z.strictObject({
  id: z.string().max(60),
  kind: z.enum(stops),
  title: line.min(1),
  /** The employer, school or event. */
  place: line,
  from: when,
  /** Empty means it goes on. */
  to: when,
  text: z.string().trim().max(4000),
  url: link,
});
export type Stop = z.infer<typeof stop>;
export const journey = z.strictObject({
  name: line,
  headline: line,
  about: z.string().trim().max(8000),
  place: line,
  links: z
    .array(z.strictObject({ label: line.min(1), url: link }))
    .max(12)
    .transform((all) => all.filter((l) => l.url)),
  seeking: z.strictObject({
    on: z.boolean(),
    text: z.string().trim().max(2000),
  }),
  stops: z.array(stop).max(100),
});
export type Journey = z.infer<typeof journey>;
export const unknown: Journey = {
  ...{ name: "", headline: "", about: "", place: "", links: [] },
  ...{ seeking: { on: false, text: "" }, stops: [] },
};
/** Newest first. What goes on today comes before what has ended. */
export const inOrder = (all: Stop[]) =>
  [...all].sort((a, b) => {
    const key = (s: Stop) => s.to || (s.kind === "moment" ? s.from : "9999");
    return key(b).localeCompare(key(a)) || b.from.localeCompare(a.from);
  });

export const article = z.strictObject({
  title: z.string().trim().min(1).max(400),
  body: z.string().trim().max(80000),
  posted: z.boolean(),
});
export interface Article {
  id: string;
  slug: string;
  title: string;
  body: string;
  posted: number;
  created: string;
  updated: string;
}
/** What goes into the published site besides questions. All of it is optional. */
export const extras = z.strictObject({
  about: z
    .strictObject({
      name: line,
      headline: line,
      about: z.string().max(8000),
      place: line,
      links: z.array(z.strictObject({ label: line, url: link })).max(12),
    })
    .optional(),
  stops: z
    .array(stop.omit({ id: true }))
    .max(100)
    .optional(),
  seeking: z.string().max(2000).optional(),
  articles: z
    .record(
      z.string().regex(/^[a-z0-9-]+$/),
      z.strictObject({
        title: z.string().trim().min(1).max(400),
        body: z.string().max(80000),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
    )
    .optional(),
});
export type Extras = z.infer<typeof extras>;
