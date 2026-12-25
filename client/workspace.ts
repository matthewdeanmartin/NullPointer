import {
  ChangeDetectorRef,
  Component,
  HostListener,
  inject,
  signal,
  DestroyRef,
} from "@angular/core";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import {
  FormsModule,
  ReactiveFormsModule,
  FormControl,
  FormGroup,
} from "@angular/forms";
import { NgTemplateOutlet, JsonPipe } from "@angular/common";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  filters,
  kinds,
  redact,
  type Draft,
  type Summary,
  type Thread,
  type Post,
  type RequestSpec,
  type Run,
  type Copy,
  type Suggestion,
  type Profile,
  type CloseReason,
  type Following,
  type Settings,
  type Site,
  closeReasons,
  simulator,
  defaultModel,
  hostFor,
  isCli,
} from "../contracts/index.ts";
import {
  bountySizes,
  myBadges,
  myReputation,
  voiceBadges,
  type Standings,
} from "../contracts/reputation.ts";
import { maxAnswerers, starters, type Message } from "../contracts/roles.ts";
import { wakes } from "../contracts/wake.ts";
import { api, demo, desktop, outdated, outside, reset, service } from "./api";
import { Avatar, mine } from "./avatar";
import { Changes } from "./changes";
import { About } from "./person";
import { Connect } from "./connect";
import { cache, Connection } from "./connection";
import { Devices } from "./devices";
import { Doctor } from "./doctor";
import { VoiceTrial } from "./trial";
import { Welcome } from "./welcome";
import { Editor } from "./editor";
import { Footer } from "./footer";
import { InboxMenu, MessageLine, type Mark } from "./inbox";
import { Review } from "./review";
import { SimilarQuestions } from "./similar";
import { Help } from "./help";
import { Prompts } from "./prompts";
import { markdown } from "./markdown";
import { Moderation, SuggestedEdit } from "./moderation";
import { Peers } from "./peers";
import { Snippets } from "./snippets";
import { Glossary } from "./glossary";
import { Hats } from "./hats";
import { JourneyPage } from "./journey";
import { Programs } from "./programs";
import { Roles } from "./roles";
import {
  load as loadSettings,
  save as saveSettings,
  settings,
} from "./settings";
import { look, looks, now, setLook, Snow, type Look } from "./season";
import { hats, voiceHats, type Hat, type HatRack } from "../contracts/hats.ts";
import type { Extras } from "../contracts/journey.ts";
import {
  detailKey,
  happenings,
  type Happening,
} from "../contracts/timeline.ts";
import {
  criteria,
  questionReasons,
  type QuestionReason,
  type Scores,
} from "../contracts/review.ts";
import { translate } from "./translations";

const prices = new Map<
  string,
  { id: string; input?: string; output?: string }
>();
const saved = {
  term: "",
  filter: "all",
  tag: "",
  pointer: "",
  literal: false,
  sort: "",
  page: 0,
  scroll: 0,
};
const titles: Record<string, string> = {
  hats: "RoHATSu",
  glossary: "Glossary",
  profile: "Your profile",
  inbox: "Inbox",
  publish: "Publish your site",
  connect: "Connect another computer",
  doctor: "Doctor",
};
/** The browser announces the first page itself, but not a move inside the app. */
let arrived = false;
/** Meta remembers its own search and filters. */
const basement = { ...saved };
const control = (s = "") => new FormControl(s, { nonNullable: true });
type Preview = {
  spec: RequestSpec;
  digest: string;
  endpoint: string;
  payload: unknown;
  addition?: string;
  sensitive: boolean;
  images: boolean;
};
type Tag = {
  example: string;
  tag: string;
  description: string;
  firstSeen: number;
  total: number;
  week: number;
};
type Rising = {
  name: string;
  url: string;
  about: string;
  stars: number;
  tag: string;
};
type Rendered = {
  changes: Record<string, string>;
  digest: string;

  url: string;
  files: Record<string, string>;
  sensitive: boolean;
};
@Component({
  selector: "np-workspace",
  imports: [
    ...[VoiceTrial, Welcome],
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    NgTemplateOutlet,
    JsonPipe,
    About,
    Changes,
    Connection,
    Editor,
    Help,
    Moderation,
    ...[
      Avatar,
      Connect,
      Devices,
      Doctor,
      Footer,
      InboxMenu,
      MessageLine,
      Roles,
    ],
    ...[Peers, Glossary, Hats, JourneyPage, Programs, Snow],
    Snippets,
    SuggestedEdit,
    SimilarQuestions,
    Review,
    Prompts,
  ],
  templateUrl: "workspace.html",
})
export class Workspace {
  route = inject(ActivatedRoute);
  router = inject(Router);
  cd = inject(ChangeDetectorRef);
  destroy = inject(DestroyRef);
  lang = localStorage.getItem("language") || "en";
  t = (key: string) => translate(key, this.lang);
  date = (value: string) =>
    new Date(value.replace(" ", "T") + "Z").toLocaleString(this.lang, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  /** Listings show plain text, so code fences and Markdown marks are noise. */
  excerpt = (body: string) =>
    body
      .slice(0, 5000)
      .replace(/^\s*(```|~~~).*$/gm, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`#>]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180);
  isCli = isCli;
  outdated = outdated;
  demo = demo;
  reset = reset;
  service = service;
  desktop = desktop;
  outside = outside;
  switchLanguage(value: string) {
    document.documentElement.lang = this.lang = value;
    localStorage.setItem("language", value);
  }
  markdown = markdown;
  redact = redact;
  kinds = kinds;
  filters = filters;
  search = this.route.snapshot.routeConfig?.path === "meta" ? basement : saved;
  pointers: string[] = [];
  labels: Tag[] = [];
  tagTerm = "";
  tagSort = "Popular";
  tagPage = 0;
  editingTag?: Tag;
  problems: string[] = [];
  synonyms: { alias: string; tag: string }[] = [];
  deletedCount = 0;
  following: Following = { watched: [], ignored: [] };
  showIgnored = false;
  watches(q: Summary) {
    return q.tags.some((t) => this.following.watched.includes(t));
  }
  /** Ignoring only tidies the plain list. A search or a tag still finds all. */
  private skips(q: Summary) {
    const { term, tag } = this.search;
    return (
      ["", "meta"].includes(this.page) &&
      !term.trim() &&
      !tag &&
      !this.watches(q) &&
      q.tags.some((t) => this.following.ignored.includes(t))
    );
  }
  get ignoredCount() {
    return this.items.filter((q) => this.skips(q)).length;
  }
  /** Changed here at once, so a quick second click builds on the first. */
  followTag(tag: string, how: keyof Following) {
    const on = this.following[how].includes(tag);
    const without = (list: string[]) => list.filter((t) => t !== tag);
    const following = {
      watched: without(this.following.watched),
      ignored: without(this.following.ignored),
    };
    if (!on) following[how].push(tag);
    this.following = following;
    void this.work(async () => {
      if (await saveSettings({ following })) return;
      // Refused, so show what is really in effect.
      this.following = settings()?.following ?? this.following;
      throw Error("following");
    });
  }
  timeline: Happening[] = [];
  happenings = happenings;
  showTimeline() {
    void this.work(async () => {
      this.timeline = await api(this.path("timeline"));
      this.modal("Timeline");
    });
  }
  explain(h: Happening) {
    const key = detailKey(h);
    return key ? this.t(key) : this.excerpt(h.detail);
  }
  shown(post: string) {
    return this.current()?.posts.some((p) => p.id === post && !p.deleted);
  }
  mergeInto = "";
  /** The current name for a tag, following a merge. */
  tagName(tag: string) {
    return this.synonyms.find((s) => s.alias === tag)?.tag ?? tag;
  }
  aliases(tag: string) {
    return this.synonyms.filter((s) => s.tag === tag).map((s) => s.alias);
  }
  get selectedTag() {
    const name = this.tagName(this.search.tag);
    return this.labels.find((x) => x.tag === name);
  }
  get matchingTags() {
    const term = this.tagTerm.trim().toLowerCase();
    const tags = this.labels.filter((t) =>
      [t.tag, ...this.aliases(t.tag)].some((n) => n.includes(term)),
    );
    if (this.tagSort === "Name")
      tags.sort((a, b) => a.tag.localeCompare(b.tag, this.lang));
    if (this.tagSort === "New") tags.sort((a, b) => b.firstSeen - a.firstSeen);
    return tags;
  }
  mergeTag() {
    void this.work(async () => {
      const into = this.mergeInto.trim().toLowerCase();
      const from = this.editingTag!.tag;
      await api("tag/merge", { from, into });
      this.close();
      await this.load(false);
      if (this.search.tag === from) this.filterBy(this.tagName(from));
    });
  }
  separate(alias: string) {
    void this.work(async () => {
      await api("tag/separate", { alias });
      await this.load(false);
    });
  }
  editTag(tag: Tag) {
    this.editingTag = { ...tag };
    this.mergeInto = "";
    this.modal("Edit tag");
  }
  saveTag() {
    void this.work(async () => {
      const { tag, description } = this.editingTag!;
      await api("tag", { tag, description });
      this.close();
      await this.load(false);
    });
  }

  items: Summary[] = [];
  loaded = signal(false);
  error = signal("");
  notice = signal("");
  current = signal<Thread | null>(null);
  dirty = signal(false);
  saving = signal(false);
  form = new FormGroup({
    title: control(),
    body: control(),
    pointer: control(),
    tags: control(),
    kind: control("general"),
  });
  edit = false;

  draftWarning = false;
  text: Record<string, string> = {};
  editing = "";
  result = "worked";
  environment = "";
  note = "";
  outcomeFor = "";
  page = this.route.snapshot.routeConfig?.path || "";
  /** Upstairs, or in the basement. */
  get area(): Site {
    return this.current()?.site ?? (this.page === "meta" ? "meta" : "main");
  }
  get home() {
    return this.area === "meta" ? "/meta" : "/";
  }
  get sections(): [string, string][] {
    if (this.area === "meta") return this.stairs;
    // Hats get a place of their own while they last.
    return now() === "hats"
      ? [...this.nav.slice(0, -2), ["hats", "RoHATSu"], ...this.nav.slice(-2)]
      : this.nav;
  }
  stairs: [string, string][] = [
    ["meta", "The basement"],
    ["glossary", "Glossary"],
    ["help", "Help"],
    ["", "Back upstairs"],
  ];
  nav: [string, string][] = [
    ["", "Questions"],
    ["tags", "Tags"],
    ["saved", "Saved"],
    ["review", "Review"],
    ["users", "Voices"],
    ["journey", "Journey"],
    ["meta", "Meta"],
    ["help", "Help"],
  ];
  profiles: Profile[] = [simulator];
  get builtIn() {
    return ["claude", "codex", "openrouter", "ollama"].flatMap(
      (id) => this.profiles.find((p) => p.id === id) ?? [],
    );
  }
  /** Who gets a turn from Post and ask. */
  answering: string[] = [];
  moderatorId = "";
  get answerers() {
    return this.profiles.filter(
      (p) => p.model && this.answering.includes(p.id),
    );
  }
  /** Left out of the question being written, and only of that one. */
  skipped: string[] = [];
  get chosen() {
    return this.answerers.filter((p) => !this.skipped.includes(p.id));
  }
  /** Where one voice has to be suggested. */
  get lead() {
    return this.answerers[0] ?? this.profiles.find((p) => p.model) ?? simulator;
  }
  /** Who judges, too. */
  get moderator() {
    return this.profiles.find((p) => p.id === this.moderatorId) ?? this.lead;
  }
  testing = false;
  /** Stays for this visit, so choosing someone does not make it vanish. */
  private greeting = false;
  private met_ = localStorage.getItem("welcome") === "off";
  get welcome() {
    if (demo || this.page || this.met_ || outside()) return false;
    this.greeting ||=
      this.loaded() &&
      !this.testing &&
      !this.answerers.length &&
      !this.items.length &&
      !this.search.term;
    return this.greeting && !this.testing;
  }
  greeted() {
    this.met_ = true;
    localStorage.setItem("welcome", "off");
  }
  test(on: boolean) {
    void this.work(async () => {
      await api("settings", { testing: on });
      await loadSettings();
      this.account(await api("account"));
      if (!on && this.page === "settings") this.openModel();
    });
  }
  private openModel() {
    const wanted =
      this.route.snapshot.queryParamMap.get("model") ??
      (this.answerers.length ? this.lead.provider : "claude");
    const profile =
      this.builtIn.find((p) => p.id === wanted) ?? this.builtIn[0];
    if (profile) this.configure(profile);
  }
  /** The newest turn of each voice that was asked to answer. */
  get turnsHere() {
    const seen = new Set<string>();
    return this.current()!.runs.filter((r) => {
      const who = r.persona?.id;
      if (r.purpose !== "turn" || (r.role ?? "member") !== "member" || !who)
        return false;
      return !seen.has(who) && !!seen.add(who);
    });
  }
  /** Posted, open, and nobody has been asked. Without a word it looks broken. */
  get unasked() {
    const q = this.current()!;
    return (
      !q.closed &&
      !q.duplicate &&
      !this.turnsHere.length &&
      !q.posts.some((p) => !p.deleted)
    );
  }
  config: Profile = { ...simulator };
  custom = false;
  hasKey?: boolean;
  stats: Standings["stats"] = {
    ...{ questions: 0, verified: 0, accepted: 0, own: 0 },
    ...{ upvotes: 0, spent: 0 },
  };
  reputation: Standings["reputation"] = {};
  tagged: Standings["tagged"] = {};
  voiceEarned: Standings["badges"]["voices"] = {};
  mine: Standings["badges"]["mine"] = {};
  inbox: Message[] = [];
  /** The newest replies from this side of the stairs. */
  get nearby() {
    return this.inbox
      .filter((i) => (i.site ?? "main") === this.area)
      .slice(0, 3);
  }
  get unread() {
    return this.inbox.filter((i) => !i.seen).length;
  }
  mark(change: Mark | { upTo: number }) {
    void this.work(async () => {
      this.inbox = await api("inbox", change);
    });
  }
  markAll() {
    this.mark({ upTo: this.inbox[0]?.seq ?? 0 });
  }
  /** Replies this page has shown, so marking one unread again sticks. */
  private met = new Set<string>();
  /** A reply counts as read once its question is on screen. */
  private meet() {
    const q = this.current();
    if (!q || document.hidden) return;
    const here = new Set(q.posts.map((p) => p.id));
    const posts = this.inbox
      .filter((i) => !i.seen && here.has(i.id) && !this.met.has(i.id))
      .map((i) => i.id);
    if (!posts.length) return;
    for (const id of posts) this.met.add(id);
    void api<Message[]>("inbox", { posts: posts.slice(0, 500), seen: true })
      .then((inbox) => {
        this.inbox = inbox;
        this.cd.markForCheck();
      })
      .catch(() => {});
  }
  /** Voices can finish while the author reads something else. */
  private async peek() {
    if (document.hidden || !this.loaded()) return;
    try {
      this.inbox = await api("inbox");
      this.cd.markForCheck();
    } catch {
      // The next look may work.
    }
  }
  rack: HatRack = { mine: [], voices: {} };
  worn = "";
  now = now;
  look = look;
  looks = looks;
  setLook = setLook;
  lookNames: Record<Look, string> = {
    auto: "By the calendar",
    hats: "RoHATSu, with snow",
    retro: "Windows 3.11",
    off: "Never",
  };
  /** The hat to draw beside a name, while hats are in season. */
  hatOf(bot: string | null): Hat | undefined {
    if (now() !== "hats") return undefined;
    if (!bot)
      return hats.find(
        (h) => h.name === this.worn && this.rack.mine.includes(h.name),
      );
    const own = this.rack.voices[bot] ?? [];
    return voiceHats.findLast((h) => own.includes(h.name));
  }
  wear(hat: string) {
    void this.work(async () => {
      this.worn = (await api("settings", { hat })).hat;
    });
  }
  risen: Rising[] = [];
  risingOn = true;
  metaSource?: boolean;
  /** Two small switches that belong to a page and not to a component. */
  flip(change: { rising?: boolean; metaSource?: boolean }) {
    void this.work(async () => {
      const s = await api<Settings>("settings", change);
      this.risingOn = s.rising;
      this.metaSource = s.metaSource;
      this.risen = [];
    });
  }
  /** Without a voice, this is the author's own. */
  reputationOf(bot: string | null) {
    return bot ? (this.reputation[bot] ?? 0) : myReputation(this.stats);
  }
  get badges() {
    return myBadges.map(
      ([name, how]) => [name, this.mine[name] ?? 0, how] as const,
    );
  }
  get earned() {
    return this.badges.filter((b) => b[1]).length;
  }
  badgesOf(bot: string) {
    const own = this.voiceEarned[bot] ?? {};
    return voiceBadges
      .filter(([name]) => own[name])
      .map(([name, how]) => ({ name, how, count: own[name] ?? 0 }));
  }
  /** A voice's best tags. */
  strengths(bot: string) {
    return Object.entries(this.tagged[bot] ?? {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }
  /** What a voice earned under this question's tags, best tag first. */
  fit(bot: string) {
    const own = this.tagged[bot] ?? {};
    return this.current()!
      .tags.map((tag) => ({
        tag,
        // Every object has a "constructor", and so may a question's tags.
        n: Object.hasOwn(own, tag) ? own[tag]! : 0,
      }))
      .filter((f) => f.n)
      .sort((a, b) => b.n - a.n);
  }
  private fitness(bot: string) {
    return this.fit(bot).reduce((n, f) => n + f.n, 0);
  }
  /** The voice with the best record here, if any has one. */
  get suggested() {
    const best = this.helpers
      .filter((p) => p.model)
      .sort((a, b) => this.fitness(b.id) - this.fitness(a.id))[0];
    return best && this.fitness(best.id) ? best.id : "";
  }
  panel = "";
  past: string[] = [];
  detail?: Run;
  modal(name: string) {
    this.panel = name;
    this.cd.detectChanges();
    const el = document.querySelector<HTMLDialogElement>("#popup")!;
    if (!el.open) el.showModal();
    el.scrollTop = 0;
  }
  close() {
    document.querySelector<HTMLDialogElement>("#popup")?.close();
    this.panel = "";
  }
  providerName(p: Profile["provider"]) {
    return {
      practice: "Test script",
      openrouter: "OpenRouter",
      ollama: "Ollama",
      claude: "Claude",
      codex: "Codex",
    }[p];
  }
  /** Fill the host for models with one first-party host. Leave other choices alone. */
  setModel(model: string) {
    this.hosts = undefined;
    if (
      this.config.provider === "openrouter" &&
      this.config.route === hostFor(this.config.model)
    )
      this.config.route = hostFor(model);
    this.config.model = model;
  }
  fillModel() {
    if (this.config.model) return;
    this.config.model =
      { ...starters, openrouter: defaultModel }[
        this.config.provider as string
      ] ?? "";
    if (this.config.provider === "openrouter")
      this.config.route = hostFor(this.config.model);
  }
  mode(p: Profile) {
    if (p.provider === "practice") return p.name;
    const provider = this.providerName(p.provider);
    return p.name === provider
      ? provider + (p.model ? " · " + p.model : "")
      : provider + " · " + p.name;
  }
  account(data: any) {
    if (!data.profiles) return;
    this.profiles = data.profiles;
    this.answering = data.answering;
    this.moderatorId = data.moderator;
    this.testing = !!data.testing;
    if (data.portrait) mine.set(data.portrait);
    this.stats = data.stats;
    this.reputation = data.reputation;
    this.tagged = data.tagged;
    this.voiceEarned = data.badges.voices;
    this.rack = data.hats ?? this.rack;
    this.worn = data.hat ?? "";
    this.mine = data.badges.mine;
    this.inbox = data.inbox;
    this.meet();
  }
  /** After a change of who does what. */
  recount() {
    void this.work(async () => this.account(await api("account")));
  }
  /** What a voice does here, in words. */
  jobs(p: Profile) {
    const s = settings();
    return [
      ...(this.answering.includes(p.id) ? ["Answers"] : []),
      ...(this.moderatorId === p.id ? ["Moderates"] : []),
      ...(s && s.peer.mode !== "off" && s.peer.voices.includes(p.id)
        ? ["Reviews answers"]
        : []),
      ...(s?.closing.on && s.closing.voices.includes(p.id)
        ? ["Votes to close"]
        : []),
    ];
  }
  /** Ticked for a voice that is new here, or while nobody answers. */
  joins = true;
  configure(p: Profile, duplicate = false) {
    this.hosts = undefined;
    this.config = { ...p };
    if (duplicate) {
      this.config.id = crypto.randomUUID();
      this.config.name = "";
      this.config.card = "";
    }
    this.joins =
      duplicate ||
      !p.model ||
      !this.answerers.length ||
      this.answering.includes(p.id);
    this.fillModel();
    this.custom = this.config.id !== this.config.provider;
    this.models = [];
    this.key = "";
    if (this.page !== "settings" || this.custom) this.modal("configuration");
    if (p.provider !== "openrouter") this.discover(true);
    if (p.provider === "openrouter") this.keyStatus();
  }
  keyStatus() {
    this.hasKey = undefined;
    void api("key")
      .then((d) => {
        this.hasKey = d.configured;
        this.cd.markForCheck();
      })
      .catch(() => {});
  }
  saveProfile() {
    void this.work(async () => {
      if (this.config.provider === "openrouter" && this.key.trim())
        await this.saveKey(false);
      const { config, joins } = this;
      this.account(await api("profile", { ...config, answers: joins }));
      await loadSettings();
      this.close();
      this.notice.set(
        config.provider === "openrouter" && this.hasKey === false
          ? this.t("Voice saved. Add an OpenRouter key to get answers.")
          : this.mode(config) +
              " · " +
              this.t(
                joins && (config.provider !== "openrouter" || this.hasKey)
                  ? "Answers your questions"
                  : "Saved",
              ),
      );
    });
  }
  async searchAll() {
    this.search.page = 0;
    if (["", "meta"].includes(this.page)) {
      this.reload();
      return;
    }
    const { area, home } = this;
    (area === "meta" ? basement : saved).term = this.search.term;
    await this.router.navigate([home]);
  }
  filterBy(tag = "", pointer = "") {
    Object.assign(this.area === "meta" ? basement : saved, {
      term: "",
      pointer,
      tag,
      filter: "all",
      page: 0,
      scroll: 0,
    });
    void this.router.navigate([this.home], {
      queryParams: tag ? { tag } : pointer ? { pointer } : {},
    });
    if (["", "meta"].includes(this.page)) this.reload();
  }
  changeBackend(provider: Profile["provider"]) {
    this.hosts = undefined;
    const base = this.profiles.find((p) => p.id === provider)!;
    this.config = {
      ...this.config,
      provider,
      model: base.model,
      route: base.route,
    };
    this.fillModel();
    this.key = "";
    this.models = [];
    if (provider === "openrouter") this.keyStatus();
  }
  editPublicTags(event: Event, c: Copy) {
    c.tags = (event.target as HTMLInputElement).value
      .split(/[,\s]+/)
      .filter(Boolean);
    this.site = undefined;
  }
  key = "";
  models: { id: string; input?: string; output?: string }[] = [];
  hosts?: string[];
  findHosts() {
    const { model } = this.config;
    void this.work(async () => {
      const hosts = await api<string[]>("hosts", { model });
      if (this.config.provider === "openrouter" && this.config.model === model)
        this.hosts = hosts;
    });
  }
  candidates: string[] = [];
  preview?: Preview;
  copies: Record<string, Copy> = {};
  source = "";
  get slugs() {
    return Object.keys(this.copies);
  }
  slug = "";

  base = "";
  site?: Rendered;
  file = "";
  withdraw = false;
  busy = signal(false);
  rendering = signal(false);
  private pending?: Promise<boolean>;
  private generation = 0;
  private searchId = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private listening = new Set<string>();
  private abort = new AbortController();
  constructor() {
    document.documentElement.lang = this.lang;
    if (["", "meta"].includes(this.page))
      this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((p) => {
        this.search.tag = p.get("tag") || "";
        if (this.search.tag) {
          this.search.filter = "all";
          this.search.term = "";
          this.search.page = 0;
        }
        this.search.pointer = p.get("pointer") || "";
        if (this.loaded()) this.reload();
      });

    this.destroy.onDestroy(() => {
      clearTimeout(this.timer);
      this.abort.abort();
    });
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.dirty.set(true);
      this.preview = undefined;
      this.site = undefined;
      this.draftWarning = this.sensitive(
        Object.values(this.form.getRawValue()).join("\n"),
      );
      this.generation++;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.flush(), 250);
    });
    // The demo's voices speak only while someone is on their question.
    const timer = demo ? undefined : setInterval(() => void this.peek(), 20000);
    this.destroy.onDestroy(() => clearInterval(timer));
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.met.clear();
      this.skipped = [];
      void this.work(async () => {
        const id = params.get("id");
        this.account(await api("account"));
        if (this.page === "settings" && !this.testing) this.openModel();
        if (this.page === "users" && !cache())
          void api("cli")
            .then((data) => {
              cache.set(data);
              this.cd.markForCheck();
            })
            .catch(() => {});
        if (this.page === "publish") await this.loadSite();
        if (["settings", "meta", "users"].includes(this.page)) {
          await loadSettings();
          const s = settings()!;
          this.risingOn = s.rising;
          this.metaSource = s.metaSource;
        }
        if (this.page === "saved") {
          this.search = {
            ...saved,
            term: "",
            pointer: "",
            tag: "",
            filter: "bookmarked",
            page: 0,
            scroll: 0,
          };
        }
        if (this.page === "tags") {
          this.search = { ...saved, term: "", page: 0 };
        }

        if (id) {
          if (!(await this.flush())) return;
          await loadSettings();
          const q = await api<Thread>("q/" + id);
          this.setThread(q);
          this.form.reset(
            {
              title: q.title,
              body: q.body,
              kind: q.kind,
              pointer: q.pointer,
              tags: q.tags.join(", "),
            },
            { emitEvent: false },
          );
          this.edit =
            !q.deleted &&
            (!q.title ||
              !q.pointer ||
              !q.revisions.some((v) => v.version === q.version));
          this.draftWarning = this.sensitive(
            Object.values(this.form.getRawValue()).join("\n"),
          );
          this.text = {};
          this.candidates = [];

          this.site = undefined;
          this.preview = undefined;
          document.title =
            (q.title || this.t("Ask a question")) + " · NullPointer";
          if (this.edit) this.focus("pointer");
          const hash = this.route.snapshot.fragment;
          if (hash)
            setTimeout(
              () => document.getElementById(hash)?.scrollIntoView(),
              50,
            );
        } else
          document.title =
            this.t(
              this.nav.find((n) => n[0] === this.page)?.[1] ||
                titles[this.page] ||
                "Settings",
            ) + " · NullPointer";
        await this.load(false);
        const anchor = this.route.snapshot.fragment;
        if (arrived && !anchor && !this.edit) this.announce();
        arrived = true;
        if (!id)
          setTimeout(() => {
            if (anchor) document.getElementById(anchor)?.scrollIntoView();
            else scrollTo(0, this.page ? 0 : this.search.scroll);
          }, 60);
      });
    });
  }
  @HostListener("window:beforeunload", ["$event"]) protect(
    event: BeforeUnloadEvent,
  ) {
    if (this.dirty() || this.text["self"]?.trim()) event.preventDefault();
  }
  @HostListener("document:visibilitychange") returned() {
    this.meet();
    void this.peek();
  }
  @HostListener("document:drop", ["$event"]) block(event: DragEvent) {
    event.preventDefault();
  }
  /** With a base address, a plain #main link would leave the page. */
  skip(event: Event) {
    event.preventDefault();
    document.getElementById("main")?.focus();
  }
  /** Moves a screen reader to the new page's heading. */
  private announce() {
    setTimeout(() => {
      const heading = document.querySelector<HTMLElement>("#main h1");
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    });
  }
  focus(id: string) {
    setTimeout(() => document.getElementById(id)?.focus());
  }
  sensitive(s: string) {
    return redact(s) !== s;
  }
  fail(e: unknown) {
    this.error.set(
      this.t(
        e instanceof Error && e.message === "demo"
          ? "The demo cannot do this. It works in the installed app."
          : e instanceof Error && e.message === "409"
            ? "This revision or action is no longer valid. Check your changes before reloading."
            : e instanceof Error && e.message === "429"
              ? "Too many turns are running, or a limit in Settings was reached."
              : "Could not complete the request. Check the fields, server and provider settings.",
      ),
    );
    if (!this.panel) this.focus("error");
  }
  async work(fn: () => Promise<void>) {
    this.error.set("");
    this.notice.set("");
    try {
      await fn();
    } catch (e) {
      this.fail(e);
    } finally {
      this.cd.markForCheck();
    }
  }
  async load(reset = true) {
    const n = ++this.searchId;
    if (reset) this.search.page = 0;
    const query = this.current()
      ? ""
      : "?term=" +
        encodeURIComponent(this.search.term) +
        "&literal=" +
        Number(this.search.literal);
    const data = await api(
      "archive" + query + (query ? "&" : "?") + "site=" + this.area,
    );
    document.documentElement.classList.toggle("meta", this.area === "meta");
    if (this.area === "main" && !this.risen.length)
      void api<Rising[]>("rising")
        .then((r) => {
          this.risen = r;
          this.cd.markForCheck();
        })
        .catch(() => {});
    if (n !== this.searchId) return;
    this.items = data.items;
    this.labels = data.tags;
    this.problems = data.problems ?? [];
    this.synonyms = data.synonyms ?? [];
    this.deletedCount = data.deleted ?? 0;
    this.following = data.following;
    this.pointers = [
      ...new Set([
        "Programming",
        "Cooking",
        "Mathematics",
        "Writing",
        "Home improvement",
        ...data.pointers,
      ]),
    ];
    this.loaded.set(true);
    this.cd.markForCheck();
  }
  remember() {
    this.search.scroll = window.scrollY;
  }
  reload() {
    void this.work(() => this.load());
  }
  get filtered() {
    const { filter, pointer, sort } = this.search;
    const tag = this.tagName(this.search.tag);
    const list = this.items.filter(
      (q) =>
        (!pointer || pointer === q.pointer) &&
        (!tag || q.tags.includes(tag)) &&
        (this.showIgnored || !this.skips(q)) &&
        (filter === "all" ||
          filter === q.status ||
          (filter === "unanswered" && !q.count) ||
          (filter === "bookmarked" && q.bookmark) ||
          (filter === "verified" && q.verified) ||
          (filter === "watched" && this.watches(q)) ||
          (filter === "published" && q.published)),
    );
    const by: Record<string, (q: Summary) => string | number> = {
      updated: (q) => q.updated,
      newest: (q) => q.created,
      viewed: (q) => q.viewed ?? "",
      answers: (q) => q.count,
      votes: (q) => q.score,
    };
    const key = by[sort];
    // Without a choice, keep the server's order: best match, or latest change.
    return key
      ? list.sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0))
      : list;
  }
  showDeleted() {
    Object.assign(this.search, {
      ...{ tag: "", pointer: "", filter: "all", page: 0 },
    });
    this.search.term = "is:deleted";
    this.search.literal = false;
    this.reload();
  }
  get draft(): Draft {
    const v = this.form.getRawValue();
    return {
      ...v,
      kind: v.kind as Draft["kind"],
      tags: v.tags
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((t) => t.toLowerCase()),
    };
  }
  linked() {
    return this.current()!.links.map((l) => l.id);
  }
  /** The draft goes to deleted questions, so a wrong click loses nothing. */
  same(id: string) {
    void this.work(async () => {
      if (!(await this.flush())) return;
      await api(this.path("action"), { action: "duplicate", target: id });
      await api(this.path("delete"), {});
      await this.router.navigate(["/q", id]);
    });
  }
  remove(post?: string) {
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(await api(this.path("delete"), { post }));
      this.edit = false;
      this.preview = undefined;
      this.candidates = this.candidates.filter((c) => c !== post);
      this.notice.set(this.t("Deleted. You can restore it."));
    });
  }
  restore(post?: string) {
    void this.work(async () => {
      this.setThread(await api(this.path("restore"), { post }));
      this.notice.set(this.t("Restored"));
    });
  }
  purge() {
    void this.work(async () => {
      await api(this.path("purge"), {});
      this.close();
      await this.router.navigate(["/"]);
    });
  }
  answerSort = "best";
  /** Numbers follow posting order, so sorting never renames an answer. */
  number(p: Post) {
    return (
      this.current()!
        .posts.filter((x) => x.type === "answer")
        .indexOf(p) + 1
    );
  }
  get answers() {
    const q = this.current()!;
    const list = this.posts("answer");
    // Closed answers stay at the end however the rest are sorted.
    const last = (a: Post, b: Post) => Number(!!a.closed) - Number(!!b.closed);
    if (this.answerSort === "newest") return list.reverse().sort(last);
    if (this.answerSort === "oldest") return list.sort(last);
    // Evidence first: what worked, then what was accepted, then what helped.
    const rank = (p: Post) =>
      (({ worked: 8, partial: 1, failed: -8 })[
        q.outcomes.find((o) => o.answer === p.id)?.result ?? ""
      ] ?? 0) +
      (p.accepted ? 4 : 0) +
      p.vote * 2 -
      (p.closed ? 100 : 0);
    return list.sort((a, b) => rank(b) - rank(a));
  }
  get deletedPosts() {
    return this.current()!.posts.filter((p) => p.deleted);
  }
  fullHistory = false;
  readonly fields = ["title", "pointer", "kind", "tags", "body"] as const;
  /** Field by field, against the version before it. */
  revisionChanges(index: number) {
    const all = this.current()!.revisions;
    const [now, old] = [all[index], all[index + 1]];
    if (!now || !old) return [];
    return this.fields
      .map((field) => ({
        field,
        before: String(old[field]).replaceAll(
          ",",
          field === "tags" ? ", " : ",",
        ),
        after: String(now[field]).replaceAll(
          ",",
          field === "tags" ? ", " : ",",
        ),
      }))
      .filter((c) => c.before !== c.after);
  }
  setThread(q: Thread) {
    this.current.set(q);
    if (this.loaded())
      void api("account")
        .then((a) => {
          this.account(a);
          this.cd.markForCheck();
        })
        .catch(() => {});

    for (const r of q.runs)
      if (r.state === "running" && !this.listening.has(r.key)) {
        this.listening.add(r.key);
        void this.work(async () => {
          try {
            await api("events/" + r.key, undefined, this.abort.signal);
          } catch {
            if (this.abort.signal.aborted) return;
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
          this.listening.delete(r.key);
          if (this.current()?.id === q.id) await this.refresh();
        });
      }
  }
  path(action: string) {
    return "q/" + this.current()!.id + "/" + action;
  }
  async refresh() {
    const q = await api<Thread>("q/" + this.current()!.id);
    if (q.id === this.current()?.id && q.version === this.current()?.version)
      this.setThread(q);
  }
  flush(): Promise<boolean> {
    if (this.pending) return this.pending;
    if (!this.dirty()) return Promise.resolve(true);
    this.saving.set(true);
    this.pending = this.saveLoop().finally(() => {
      this.pending = undefined;
      this.saving.set(false);
    });
    return this.pending;
  }
  async saveLoop() {
    try {
      while (this.dirty()) {
        const tick = this.generation;
        const item = await api<Summary>(this.path("save"), {
          version: this.current()!.version,
          draft: this.draft,
        });
        this.current.update((q) => ({ ...q!, ...item }));
        if (tick === this.generation) this.dirty.set(false);
      }
      this.error.set("");
      return true;
    } catch (e) {
      this.fail(e);
      return false;
    }
  }
  includeComment(p: Post) {
    this.form.controls.body.setValue(
      [this.draft.body, p.body].filter(Boolean).join("\n\n"),
    );
    this.edit = true;
    this.focus("title");
  }
  get rendered() {
    const source = this.site?.files[this.file] || "";
    return (
      source
        .match(/<main>([\s\S]*?)<\/main>/)?.[1]
        ?.replace(/<script[\s\S]*?<\/script>/g, "")
        .replace(/ href="[^"]*"/g, "") || ""
    );
  }
  /** Posts first if needed, then gives them a turn at once. No dialog. */
  async ask(...who: Profile[]) {
    const missing = who.find((p) => !p.model);
    if (missing) {
      this.configure(missing);
      return;
    }
    const ids = who.map((p) => p.id);
    if (this.edit) await this.done(ids);
    if (this.edit || !ids.length) return;
    if (this.current()!.closed) {
      this.notice.set(
        this.t("This question is closed, so nobody was asked to answer."),
      );
      this.focus("notice");
      return;
    }
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(await api(this.path("panel"), { who: ids }));
    });
  }
  /** The same turn again, with whatever was special about it. */
  retry(run: Run) {
    if (run.role === "moderator") return this.moderate();
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(
        await api(this.path("turn"), { who: run.persona!.id, again: run.key }),
      );
    });
  }
  mostVoices = maxAnswerers;
  panelVoices: string[] = [];
  get ready() {
    return this.helpers.filter((p) => p.model);
  }
  chooseSeveral() {
    this.panelVoices = this.answerers.map((p) => p.id);
    this.modal("Ask several");
  }
  askSeveral() {
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(await api(this.path("panel"), { who: this.panelVoices }));
      this.close();
    });
  }
  bounty = { who: "", amount: 0, model: "", effort: "high" };
  get affordable() {
    return bountySizes.filter((n) => n <= this.reputationOf(null));
  }
  get openBounty() {
    return this.current()!.bounties.find((b) => !b.answer);
  }
  prizeFor(answer: string) {
    return this.current()!
      .bounties.filter((b) => b.answer === answer)
      .reduce((n, b) => n + b.amount, 0);
  }
  backer(who: string) {
    const model = this.ready.find((p) => p.id === who)?.model ?? "";
    Object.assign(this.bounty, { who, model });
  }
  startBounty() {
    const [amount] = this.affordable;
    const voice =
      this.ready.find((p) => this.answering.includes(p.id)) ?? this.ready[0];
    if (!amount || !voice) return;
    this.bounty.amount = amount;
    this.backer(voice.id);
    this.modal("Offer a bounty");
  }
  offer() {
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(await api(this.path("bounty"), this.bounty));
      this.close();
    });
  }
  closeReasons = closeReasons;
  closing = { answer: "", reason: "wrong" as CloseReason, note: "" };
  /** Closed answers are out of the running. */
  get judgeable() {
    return this.posts("answer").filter((p) => !p.closed);
  }
  startClosing(answer: string) {
    this.closing = { answer, reason: "wrong", note: "" };
    this.modal("Close answer");
  }
  rubric(scores: Scores) {
    return criteria
      .map((c) => `${this.t("rubric-" + c)} ${scores[c]}/3`)
      .join(" · ");
  }
  questionReasons = questionReasons.filter((r) => r !== "duplicate");
  closingQuestion = { reason: "details" as QuestionReason, note: "" };
  startClosingQuestion() {
    this.closingQuestion = { reason: "details", note: "" };
    this.modal("Close question");
  }
  /** Peer votes on an answer as it is now. */
  peersOf(answer: string) {
    return this.current()!.peers.filter((r) => r.answer === answer);
  }
  peerCount(answer: string, vote: number) {
    return this.peersOf(answer).filter((r) => r.vote === vote).length;
  }
  /** Someone chosen as a reviewer has another voice's answer left to grade. */
  get reviewable() {
    const peer = settings()?.peer;
    return (
      !!peer &&
      peer.mode !== "off" &&
      this.judgeable.some(
        (p) =>
          p.bot &&
          peer.voices.some(
            (v) =>
              v !== p.bot &&
              !this.peersOf(p.id).some(
                (r) => r.author === this.profiles.find((x) => x.id === v)?.name,
              ),
          ),
      )
    );
  }
  get reviewing() {
    return this.current()!.runs.some(
      (r) => r.state === "running" && r.role === "reviewer",
    );
  }
  askPeers() {
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(await api(this.path("peer"), {}));
    });
  }
  repeatTerm = "";
  findRepeat() {
    this.repeatTerm = this.current()!.title;
    this.modal("Mark as duplicate");
  }
  /** Asks the moderator to look. It can only suggest and ask. */
  moderate() {
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(await api(this.path("moderate"), {}));
    });
  }
  get moderating() {
    return this.current()?.runs.some(
      (r) => r.state === "running" && r.role === "moderator",
    );
  }
  /** True once the newest check of this version found nothing to change. */
  get looksGood() {
    const q = this.current()!;
    const last = q.runs.find((r) => r.role === "moderator");
    return (
      last?.state === "done" &&
      last.version === q.version &&
      !JSON.parse(last.result || "{}").posts?.length
    );
  }
  undoReject(id: string) {
    void this.work(async () =>
      this.setThread(await api(this.path("suggestion"), { id, state: "open" })),
    );
  }
  decide(s: Suggestion, state: "used" | "dismissed") {
    void this.work(async () => {
      const q = await api<Thread>(this.path("suggestion"), { id: s.id, state });
      this.setThread(q);
      if (state === "dismissed") {
        this.notice.set(this.t("Edit rejected. Your question is unchanged."));
        return;
      }
      const { tags, ...rest } = s.content;
      this.form.patchValue({
        ...rest,
        ...(tags ? { tags: tags.join(", ") } : {}),
      });
      this.edit = true;
      this.focus("title");
    });
  }
  working(id: string) {
    return this.current()?.runs.find(
      (r) => r.state === "running" && r.persona?.id === id,
    );
  }
  /** Configured voices, then the apps still to set up. */
  get helpers() {
    const answers = (p: Profile) => this.answering.includes(p.id);
    if (demo) return this.profiles.filter((p) => p.model);
    const real = this.profiles.filter((p) => p.provider !== "practice");
    const ready = this.profiles.filter(
      (p) => p.model && (p.provider !== "practice" || answers(p)),
    );
    return [
      ...ready.sort(
        (a, b) =>
          this.fitness(b.id) - this.fitness(a.id) ||
          Number(answers(b)) - Number(answers(a)),
      ),
      ...real.filter((p) => !p.model && isCli(p.provider)),
    ];
  }
  /** Who a comment will reach, shown before it is sent. */
  reaches(text = "", parent: string | null = null) {
    return text.trim()
      ? wakes(text, parent, this.current()!.posts, this.profiles)
          .map((p) => p.name)
          .join(", ")
      : "";
  }
  /** What a voice was told, read and did during its turn. */
  record(run: Run) {
    return run.purpose === "turn" && run.result
      ? (JSON.parse(run.result) as {
          system: string;
          opening: string;
          calls: { tool: string; input: unknown; output: string }[];
        })
      : null;
  }
  appState(p: Profile) {
    const app = cache()?.apps.find((a) => a.id === p.provider);
    if (!app) return "";
    return !app.found
      ? "Not installed"
      : app.auth === "ready"
        ? "Signed in"
        : app.auth === "signed-out"
          ? "Signed out"
          : "";
  }
  async done(asking: string[] = []) {
    if (
      !this.form.controls.pointer.value.trim() ||
      !this.form.controls.title.value.trim()
    ) {
      this.error.set(this.t("Choose a Pointer and enter a title."));
      this.focus(
        !this.form.controls.pointer.value.trim() ? "pointer" : "title",
      );
      return;
    }
    if (await this.flush()) {
      try {
        this.setThread(
          await api(this.path("submit"), {
            version: this.current()!.version,
            asking,
          }),
        );
        this.account(await api("account"));
      } catch (e) {
        this.fail(e);
        return;
      }
      this.edit = false;
      await this.postOwn();
      this.focus("heading");
      this.cd.markForCheck();
    }
  }
  /** Answering your own question while asking it, as on a blog. */
  selfAnswer = false;
  private async postOwn() {
    const body = this.text["self"]?.trim();
    if (!this.selfAnswer || !body) return;
    const { version } = this.current()!;
    this.setThread(
      await api(this.path("action"), {
        ...{ action: "post", type: "answer", parent: null, body, version },
      }),
    );
    this.text["self"] = "";
    this.selfAnswer = false;
  }
  async create(source?: string) {
    if (!(await this.flush())) return;
    await this.work(async () => {
      const item = await api("new", {
        ...{ key: crypto.randomUUID(), source, site: this.area },
      });
      await this.router.navigate(["/q", item.id]);
    });
  }
  action(data: Record<string, unknown>, clear?: string) {
    void this.work(async () => {
      if (!(await this.flush())) return;
      this.setThread(
        await api(this.path("action"), {
          ...data,
          version: this.current()!.version,
        }),
      );
      if (clear) this.text[clear] = "";
      this.editing = "";
      if (
        [
          ...["Record outcome", "Close answer"],
          ...["Mark as duplicate", "Close question"],
        ].includes(this.panel)
      )
        this.close();
      this.outcomeFor = "";
      this.note = "";
      this.preview = undefined;
    });
  }
  post(key: string, type = "comment", parent: string | null = null) {
    this.action({ action: "post", body: this.text[key], type, parent }, key);
  }
  posts(type: string, parent: string | null = null) {
    return this.current()!.posts.filter(
      (p) => p.type === type && p.parent === parent && !p.deleted,
    );
  }
  runFor(p: Post) {
    return this.current()!.runs.find((r) => r.key === p.run);
  }
  outcome() {
    this.action({
      action: "outcome",
      answer: this.outcomeFor,
      result: this.result,
      environment: this.environment,
      note: this.note,
    });
  }
  toggle(ids: string[], id: string) {
    if (ids.includes(id)) ids.splice(ids.indexOf(id), 1);
    else ids.push(id);
    this.preview = undefined;
    this.site = undefined;
  }
  discover(quiet = false) {
    const who = this.config.provider;
    if (quiet) {
      // Only a convenience: the model can always be typed.
      void api("models/" + who)
        .then((list) => {
          if (this.config.provider === who) this.models = list;
          this.cd.markForCheck();
        })
        .catch(() => {});
      return;
    }
    void this.work(async () => {
      const list = await api("models/" + who);
      if (who === "openrouter") for (const m of list) prices.set(m.id, m);
      if (this.config.provider === who) this.models = list;
    });
  }
  get price() {
    return prices.get(this.moderator.model);
  }
  async saveKey(remove: boolean) {
    await api("key", { key: remove ? "" : this.key.trim() });
    this.key = "";
    this.hasKey = !remove;
    this.notice.set(this.t("Credential updated"));
  }
  credential(remove = false) {
    void this.work(() => this.saveKey(remove));
  }
  judge() {
    const open = this.judgeable.map((p) => p.id);
    this.candidates = this.candidates.filter((c) => open.includes(c));
    void this.work(async () => {
      this.preview = undefined;
      // Judging answers is a moderator's kind of work.
      const who = this.moderator;
      const spec: RequestSpec = {
        purpose: "judge",
        key: crypto.randomUUID(),
        model: who.model,
        route: who.route,
        persona: who,
        version: this.current()!.version,
        provider: who.provider,
        candidates: this.candidates,
      };
      this.preview = await api(this.path("preview"), spec);
      this.modal("Confirm request");
    });
  }
  send() {
    const preview = this.preview!;
    this.busy.set(true);
    void this.work(async () => {
      try {
        this.setThread(
          await api(this.path("run"), {
            spec: preview.spec,
            digest: preview.digest,
          }),
        );
        this.close();
        this.preview = undefined;
      } finally {
        this.busy.set(false);
      }
    });
  }
  cancel(key: string) {
    void this.work(async () => {
      await api("cancel", { key });
      await this.refresh();
    });
  }
  offered: Extras = {};
  include = {
    ...{ about: false, stops: false, seeking: false },
    articles: [] as string[],
  };
  get posts_() {
    return Object.entries(this.offered.articles ?? {});
  }
  /** Only what is ticked. Nothing at all when nothing is. */
  get extras(): Extras | undefined {
    const { offered: o, include } = this;
    const chosen = this.posts_.filter(([slug]) =>
      include.articles.includes(slug),
    );
    const parts: Extras = {
      ...(include.about ? { about: o.about } : {}),
      ...(include.stops ? { stops: o.stops } : {}),
      ...(include.seeking ? { seeking: o.seeking } : {}),
      ...(chosen.length ? { articles: Object.fromEntries(chosen) } : {}),
    };
    return Object.keys(parts).length ? parts : undefined;
  }
  async loadSite() {
    const data = await api("site");
    this.copies = data.copies;
    this.base = data.base;
    this.source = data.source;
    this.offered = data.offered ?? {};
    const before: Extras = data.published ?? {};
    this.include = {
      ...{ about: !!before.about, stops: !!before.stops },
      seeking: before.seeking !== undefined,
      articles: Object.keys(before.articles ?? {}),
    };
    this.slug = this.slugs[0] || "";
    this.site = undefined;
  }
  publish(approve = false) {
    void this.work(async () => {
      const input = {
        base: this.base,
        source: this.source,
        withdraw: this.withdraw,
        copies: this.withdraw ? {} : this.copies,
        ...(this.withdraw ? {} : { extras: this.extras }),
        approval: approve ? this.site?.digest : undefined,
      };
      this.rendering.set(true);
      const data = await api("publish", input).finally(() =>
        this.rendering.set(false),
      );
      if (approve) {
        this.notice.set(this.t("Exported to") + " " + data.dest);
        await this.loadSite();
        this.focus("notice");
      } else {
        this.site = data;
        this.file = "index.html";
      }
    });
  }
  files() {
    return Object.keys(this.site?.files || {});
  }
  restart() {
    void this.work(async () => {
      await api("restart", {});
      this.notice.set(this.t("Restarting…"));
      // Give the old copy time to go, then wait for the new one.
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const up = await fetch("/api/session", {
          headers: { "x-nullpointer": "start" },
        }).then(
          (r) => r.ok,
          () => false,
        );
        if (up && i > 1) return location.reload();
      }
      throw Error("restart");
    });
  }
  utility(op: string) {
    void this.work(async () => {
      const data = await api(op, {});
      this.notice.set(
        data.file ||
          this.t(op === "shutdown" ? "Server stopped" : "Search rebuilt"),
      );
      this.focus("notice");
    });
  }
}
