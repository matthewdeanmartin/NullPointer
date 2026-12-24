import { Worker } from "node:worker_threads";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  type Copy,
  type Publication,
  publicCopy,
  redact,
  forPublic,
} from "../contracts/index.ts";
import { extras, inOrder, type Extras } from "../contracts/journey.ts";
import { fingerprint } from "./provider.ts";
import { type Store, check } from "./store.ts";

/** Exact, so a preview looks the same everywhere. */
export const hugoVersion = "0.172.3";
export function buildSite(
  pages: Record<string, Copy>,
  base: string,
  demo = false,
  extra: Extras = {},
) {
  const folder = mkdtempSync(join(tmpdir(), "nullpointer-"));
  try {
    check(
      execFileSync("hugo", ["version"], { encoding: "utf8" }).includes(
        `v${hugoVersion}-`,
      ),
    );
    cpSync(new URL("../theme/", import.meta.url), folder, { recursive: true });
    mkdirSync(join(folder, "content/questions"), { recursive: true });
    writeFileSync(
      join(folder, "hugo.json"),
      JSON.stringify({
        title: "NullPointer",
        baseURL: base,
        locale: "en",
        params: { demo },
        taxonomies: { tag: "tags" },
        pagination: { pagerSize: 20 },
        outputs: { home: ["html", "rss", "json", "llms"] },
        outputFormats: {
          llms: {
            ...{ mediaType: "text/plain", baseName: "llms" },
            isPlainText: true,
          },
        },
      }),
    );
    for (const [slug, source] of Object.entries(pages)) {
      check(/^[a-z0-9-]+$/.test(slug));
      const copy = publicCopy.parse(source);
      writeFileSync(
        join(folder, "content/questions", slug + ".md"),
        JSON.stringify({
          title: copy.title,
          tags: copy.tags,
          params: { question: copy.body, responses: copy.answers },
        }) + "\n",
      );
    }
    const { about, stops, seeking, articles } = extras.parse(extra);
    const file = (name: string, data: object) => {
      const path = join(folder, "content", name);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, JSON.stringify(data) + "\n");
    };
    if (about || stops?.length || seeking !== undefined)
      file("about.md", {
        ...{ title: about?.name || "About me", layout: "about" },
        params: {
          ...{ about: about ?? {}, seeking: seeking ?? "" },
          stops: inOrder((stops ?? []).map((s) => ({ ...s, id: "" }))),
          open: seeking !== undefined,
        },
      });
    for (const [slug, { title, body, date }] of Object.entries(articles ?? {}))
      file(`posts/${slug}.md`, {
        ...{ title, date, params: { text: body, author: about?.name ?? "" } },
      });
    execFileSync("hugo", ["--noBuildLock"], {
      cwd: folder,
      stdio: "pipe",
      timeout: 600000,
    });
    const root = join(folder, "public");
    const files: Record<string, string> = {};
    for (const f of readdirSync(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (f.isFile()) {
        const path = join(f.parentPath, f.name);
        files[path.slice(root.length + 1).replaceAll("\\", "/")] = readFileSync(
          path,
          "utf8",
        );
      }
    }
    return files;
  } finally {
    rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries: 6,
      retryDelay: 250,
    });
  }
}
export function writeFiles(dest: string, files: Record<string, string>) {
  for (const [name, data] of Object.entries(files)) {
    const path = resolve(dest, name);
    check(
      path.startsWith(
        resolve(dest) + (process.platform === "win32" ? "\\" : "/"),
      ),
    );
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, data);
  }
}
export function render(
  pages: Record<string, Copy>,
  base: string,
  extra: Extras = {},
): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      // The desktop app ships this file compiled.
      new URL(
        import.meta.url.endsWith(".ts") ? "./render.ts" : "./render.mjs",
        import.meta.url,
      ),
      {
        workerData: { pages, base, extra },
      },
    );
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      if (code) reject(Error("Render failed"));
    });
  });
}
// Pin one latest submitted revision per question. Working drafts never enter this projection.
function sources(s: Store) {
  const rows = s.all(
    "SELECT q,version,content FROM revisions r WHERE version=(SELECT MAX(version) FROM revisions WHERE q=r.q) AND q IN (SELECT id FROM questions WHERE deleted IS NULL AND site='main') ORDER BY q",
  );
  const entries = rows.map(({ q, version, content }) => {
    const page = JSON.parse(content);
    const answers = s.all(
      "SELECT id,body FROM posts WHERE q=? AND type='answer' AND deleted IS NULL AND closed IS NULL ORDER BY rowid",
      q,
    );
    const slug =
      s.one("SELECT slug FROM public_ids WHERE q=?", q)?.slug ?? randomUUID();
    s.run("INSERT OR IGNORE INTO public_ids VALUES(?,?)", q, slug);
    return {
      q,
      version,
      slug,
      selected: answers.map((a) => a.id),
      copy: publicCopy.parse({
        title: page.title,
        body: forPublic(page.body),
        tags: s.canonical(page.tags),
        answers: answers.map((a) => forPublic(a.body)),
      }),
    };
  });
  const prior =
    s.one("SELECT base FROM site_exports ORDER BY rowid DESC LIMIT 1") ??
    s.one("SELECT base FROM publications LIMIT 1");
  return {
    entries,
    base: prior?.base ?? "",
    source: fingerprint([
      entries,
      s.journey(),
      s.articles(),
      s.one("SELECT count(*) total FROM site_exports"),
    ]),
  };
}
const lastExtras = (s: Store): Extras => {
  const saved = s.setting("published.extras");
  return (saved && extras.safeParse(JSON.parse(saved)).data) || {};
};
export function siteSource(s: Store) {
  const { entries, base, source } = s.tx(() => sources(s));
  const { name, headline, about, place, links, stops, seeking } = s.journey();
  const offered: Extras = {
    about: {
      ...{ name, headline, about: forPublic(about), place, links },
    },
    stops: stops.map(({ id: _, text, ...rest }) => ({
      ...rest,
      text: forPublic(text),
    })),
    seeking: forPublic(seeking.text),
    articles: Object.fromEntries(
      s
        .articles()
        .filter((a) => a.posted)
        .map((a) => [
          a.slug,
          {
            ...{ title: a.title, body: forPublic(a.body) },
            date: a.created.slice(0, 10),
          },
        ]),
    ),
  };
  return {
    /** All that could be published about the author, and what already is. */
    ...{ offered, published: lastExtras(s) },
    source,
    base,
    copies: Object.fromEntries(entries.map((e) => [e.slug, e.copy])) as Record<
      string,
      Copy
    >,
  };
}
type Build = (
  pages: Record<string, Copy>,
  base: string,
  extra: Extras,
) => Record<string, string> | Promise<Record<string, string>>;
export async function publish(
  s: Store,
  input: Publication,
  build: Build = (pages, base, extra) => buildSite(pages, base, false, extra),
) {
  const { entries, source, base } = s.tx(() => sources(s));
  check(input.source === source);
  const old: Record<string, Copy> = {};
  for (const p of s.all(
    "SELECT * FROM publications WHERE base=? AND copy IS NOT NULL",
    input.base,
  ))
    old[p.slug] = JSON.parse(p.copy);
  const pages: Record<string, Copy> = {};
  if (input.withdraw)
    check(
      base === input.base &&
        Object.keys(old).length &&
        Object.keys(input.copies).length === 0 &&
        !input.extras,
    );
  else {
    check(
      (entries.length || input.extras) &&
        entries.length === Object.keys(input.copies).length,
    );
    for (const e of entries) {
      const copy = input.copies[e.slug];
      check(copy && copy.answers.length === e.selected.length);
      pages[e.slug] = copy;
    }
  }
  const before =
    base === input.base && s.setting("published.extras")
      ? lastExtras(s)
      : undefined;
  const previous: Record<string, string> =
    !input.approval && (Object.keys(old).length || before)
      ? await build(old, input.base, before ?? {})
      : {};
  const files = await build(pages, input.base, input.extras ?? {});
  check(s.tx(() => sources(s)).source === source);
  const digest = fingerprint({
    source,
    base: input.base,
    withdraw: input.withdraw,
    extras: input.extras ?? {},
    pages,
    files,
  });
  if (!input.approval) {
    const changes: Record<string, string> = {};
    for (const f of new Set([
      ...Object.keys(previous),
      ...Object.keys(files),
    ])) {
      if (previous[f] !== files[f])
        changes[f] = !(f in files)
          ? "removed"
          : f in previous
            ? "changed"
            : "added";
    }
    return {
      digest,
      url: input.base,
      files,
      changes,
      sensitive: Object.values(files).some((f) => redact(f) !== f),
    };
  }
  check(input.approval === digest);
  const dest = join(s.dir, "exports", randomUUID());
  writeFiles(join(dest, "site"), files);
  mkdirSync(join(dest, ".github/workflows"), { recursive: true });
  cpSync(
    new URL("../theme-pages.yml", import.meta.url),
    join(dest, ".github/workflows/pages.yml"),
  );
  s.tx(() => {
    check(sources(s).source === source);
    s.run(
      "INSERT INTO site_exports(digest,base,withdraw) VALUES(?,?,?)",
      digest,
      input.base,
      Number(input.withdraw),
    );
    s.put("published.extras", input.extras ? JSON.stringify(input.extras) : "");
    // A question deleted since the last export is gone from this one too.
    s.run("UPDATE publications SET copy=NULL WHERE base=?", input.base);
    for (const { q, version, slug, selected } of entries) {
      const copy = input.withdraw ? null : JSON.stringify(pages[slug]);
      s.run(
        "INSERT INTO publications VALUES(?,?,?,?) ON CONFLICT(q) DO UPDATE SET copy=excluded.copy,base=excluded.base",
        q,
        slug,
        input.base,
        copy,
      );
      s.run(
        "INSERT INTO exports(q,version,selected,base,slug,copy,digest) VALUES(?,?,?,?,?,?,?)",
        q,
        version,
        JSON.stringify(input.withdraw ? [] : selected),
        input.base,
        slug,
        copy,
        digest,
      );
    }
  });
  return { dest, url: input.base };
}
