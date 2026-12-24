import { Component, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import type { Settings } from "../contracts/index.ts";
import type { Journey } from "../contracts/journey.ts";
import type { Portrait, PortraitSource } from "../contracts/roles.ts";
import {
  experiences,
  levels,
  nobody,
  suggest,
  type Level,
  type Person,
  type Source,
} from "../contracts/person.ts";
import { api, demo, upload } from "./api";
import { Avatar, mine } from "./avatar";
import { redraw } from "./editor";
import { Snippets } from "./snippets";
import { translate } from "./translations";

/** Made to be read. Editing is a separate step. */
@Component({
  selector: "np-person",
  imports: [Avatar, FormsModule, RouterLink, Snippets],
  template: `
    <div class="row profileHead">
      <np-avatar [size]="editing() ? 72 : 104" />
      <div class="grow">
        <h1>{{ name() || t("Your profile") }}</h1>
        @if (journey(); as j) {
          @if (j.headline || j.place) {
            <p class="headline">
              {{ j.headline }}
              @if (j.place) {
                <small>{{ j.place }}</small>
              }
            </p>
          }
        }
        <ng-content select="[standing]" />
      </div>
      @if (!editing()) {
        <button type="button" (click)="start()">{{ t("Edit profile") }}</button>
      }
    </div>
    <p role="status">{{ t(message()) }}</p>
    @if (error()) {
      <p class="warning" role="alert">{{ t(error()) }}</p>
    }
    @if (editing()) {
      <p>
        {{
          t(
            "Voices read this before they answer, so they can skip what you know and explain what you do not."
          )
        }}
      </p>
      <section class="stack">
        <h2>{{ t("Your picture") }}</h2>
        <div class="row">
          <button type="button" [disabled]="busy()" (click)="file.click()">
            {{ t("Upload a picture") }}
          </button>
          <input
            #file
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp,image/gif"
            (change)="picked(file)"
          />
          @if (person.github; as g) {
            <button
              type="button"
              [disabled]="busy()"
              (click)="fetchPicture('github', g.login)"
            >
              {{ t("Use my GitHub picture") }}
            </button>
          }
          <button type="button" [disabled]="busy()" (click)="reroll()">
            {{ t(portrait().image ? "Use a pattern" : "Another pattern") }}
          </button>
        </div>
        <div class="row">
          <label class="grow"
            >{{ t("Email for Gravatar")
            }}<input
              type="email"
              autocomplete="email"
              [(ngModel)]="email"
              (keydown.enter)="fetchPicture('gravatar', email)"
          /></label>
          <button
            type="button"
            [disabled]="busy() || !email.trim()"
            (click)="fetchPicture('gravatar', email)"
          >
            {{ t("Get it from Gravatar") }}
          </button>
        </div>
        <small>{{
          t(
            "Optional. This sends a scrambled form of the address (a SHA-256 hash) to gravatar.com once and keeps a copy of the picture here. The address is not saved. Voices never see your picture."
          )
        }}</small>
      </section>
      <section class="stack">
        <h2>{{ t("Who you are") }}</h2>
        <label
          >{{ t("About you")
          }}<textarea
            rows="5"
            maxlength="4000"
            [(ngModel)]="about"
            (ngModelChange)="changed()"
            [placeholder]="
              t(
                'Your system, tools and experience. For example: Windows 11, Python 3.12, new to SQL.'
              )
            "
          ></textarea>
        </label>
        <label
          >{{ t("Experience")
          }}<select [(ngModel)]="person.experience" (ngModelChange)="changed()">
            @for (e of experiences; track e) {
              <option [value]="e">{{ t(experienceText[e]) }}</option>
            }
          </select></label
        >
      </section>
      <section class="stack">
        <h2>{{ t("Skills") }}</h2>
        @for (s of person.skills; track s.name; let i = $index) {
          <div class="row skill">
            <b class="grow">{{ s.name }}</b>
            <select
              [attr.aria-label]="t('Level') + ' ' + s.name"
              [(ngModel)]="s.level"
              (ngModelChange)="changed()"
            >
              @for (l of levels; track l) {
                <option [value]="l">{{ t(levelText[l]) }}</option>
              }
            </select>
            <button
              type="button"
              class="link"
              [attr.aria-label]="t('Remove') + ' ' + s.name"
              (click)="remove(i)"
            >
              {{ t("Remove") }}
            </button>
          </div>
        } @empty {
          <small>{{
            t("None yet. Add your own, or import a profile for suggestions.")
          }}</small>
        }
        <div class="row">
          <label class="grow"
            >{{ t("Add a skill")
            }}<input
              maxlength="60"
              [(ngModel)]="skill"
              (keydown.enter)="add(skill)"
              placeholder="sql"
          /></label>
          <button type="button" [disabled]="!skill.trim()" (click)="add(skill)">
            {{ t("Add") }}
          </button>
        </div>
        @if (suggestions().length) {
          <div class="similar">
            <h2>{{ t("Suggested from your profiles") }}</h2>
            <small>{{
              t(
                "Based on scored answers and how many projects use a language. Check the levels: numbers do not know how good you are."
              )
            }}</small>
            <div class="row">
              @for (s of suggestions(); track s.name) {
                <button type="button" (click)="add(s.name, s.level)">
                  + {{ s.name }} · {{ t(levelText[s.level]) }}
                </button>
              }
            </div>
            <button type="button" class="link" (click)="addAll()">
              {{ t("Add all") }}
            </button>
          </div>
        }
      </section>
      <div class="row">
        <button
          type="button"
          class="primary"
          [disabled]="!dirty()"
          (click)="finish()"
        >
          {{ t("Save") }}
        </button>
        <button type="button" (click)="stop()">
          {{ t(dirty() ? "Cancel" : "Done") }}
        </button>
      </div>
      <section class="stack">
        <h2>{{ t("Profiles elsewhere") }}</h2>
        <p>
          {{
            t(
              "Copies what anyone can see on your public page. No sign-in is needed. Voices can read it too."
            )
          }}
        </p>
        @for (s of sources; track s.id) {
          <div class="row">
            <label class="grow"
              >{{ s.name
              }}<input
                [(ngModel)]="who[s.id]"
                [placeholder]="s.example"
                (keydown.enter)="bring(s.id)"
            /></label>
            <button
              type="button"
              [disabled]="busy() || !who[s.id].trim()"
              [attr.aria-label]="
                t(person[s.id] ? 'Update' : 'Import') + ' ' + s.name
              "
              (click)="bring(s.id)"
            >
              {{ t(person[s.id] ? "Update" : "Import") }}
            </button>
          </div>
        }
      </section>
    } @else if (loaded()) {
      @if (about.trim()) {
        <p class="lines bio">{{ about }}</p>
      }
      @if (journey()?.about; as story) {
        <div class="bio" [npText]="story" [npLang]="lang()"></div>
      }
      @if (person.experience || person.skills.length) {
        <h2>{{ t("Skills") }}</h2>
        @if (person.experience) {
          <p>{{ t(experienceText[person.experience]) }}</p>
        }
        <dl class="skills">
          @for (group of grouped(); track group.level) {
            <dt>{{ t(levelText[group.level]) }}</dt>
            <dd>
              @for (name of group.names; track name) {
                <span class="usa-tag">{{ name }}</span>
              }
            </dd>
          }
        </dl>
      }
      @if (blank()) {
        <p class="bio">
          {{
            t(
              "Nothing here yet. Say what you know and use, and voices can skip the basics."
            )
          }}
        </p>
      }
      <p>
        <a routerLink="/journey">{{ t("Your journey and posts") }} →</a>
      </p>
    }
    @if (person.github; as g) {
      <article class="card">
        <div class="row">
          <h2 class="grow">
            <a [href]="g.url" target="_blank" rel="noopener noreferrer"
              >GitHub · {{ g.login }}</a
            >
          </h2>
          @if (editing()) {
            <button
              type="button"
              class="link"
              [attr.aria-label]="t('Remove') + ' GitHub'"
              (click)="forget('github')"
            >
              {{ t("Remove") }}
            </button>
          }
        </div>
        @if (g.bio) {
          <p>{{ g.bio }}</p>
        }
        <p>
          <small
            >{{ t("Since") }} {{ g.since.slice(0, 4) }} · {{ g.repos }}
            {{ t("projects") }} · {{ g.stars }} {{ t("stars") }} ·
            {{ t("copied") }} {{ g.fetched }}</small
          >
        </p>
        <p>
          @for (l of g.languages; track l.name) {
            <span class="usa-tag">{{ l.name }} · {{ l.repos }}</span>
          }
        </p>
        @for (p of g.projects; track p.name) {
          <p>
            <b>{{ p.name }}</b> {{ p.about }}
          </p>
        }
      </article>
    }
    @if (person.stackoverflow; as o) {
      <article class="card">
        <div class="row">
          <h2 class="grow">
            <a [href]="o.url" target="_blank" rel="noopener noreferrer"
              >Stack Overflow · {{ o.name }}</a
            >
          </h2>
          @if (editing()) {
            <button
              type="button"
              class="link"
              [attr.aria-label]="t('Remove') + ' Stack Overflow'"
              (click)="forget('stackoverflow')"
            >
              {{ t("Remove") }}
            </button>
          }
        </div>
        @if (o.about) {
          <p class="lines">{{ o.about }}</p>
        }
        <p>
          <small
            >{{ t("Since") }} {{ o.since.slice(0, 4) }} · {{ t("reputation") }}
            {{ o.reputation.toLocaleString(lang()) }} · {{ t("badges") }}:
            {{ o.badges.gold }} {{ t("gold") }}, {{ o.badges.silver }}
            {{ t("silver") }}, {{ o.badges.bronze }} {{ t("bronze") }} ·
            {{ t("copied") }} {{ o.fetched }}</small
          >
        </p>
        <p>
          @for (g of o.tags; track g.name) {
            <span class="usa-tag"
              >{{ g.name }} · {{ g.answers }}
              {{ t(g.answers === 1 ? "answer" : "answers") }}, {{ t("score") }}
              {{ g.score }}</span
            >
          }
        </p>
      </article>
    }
  `,
})
export class About {
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  experiences = experiences;
  levels = levels;
  experienceText = {
    "": "Not said",
    new: "New to this kind of work",
    some: "Some experience",
    deep: "Very experienced",
  };
  levelText = {
    learning: "Learning",
    comfortable: "Comfortable",
    strong: "Strong",
  };
  sources: { id: Source; name: string; example: string }[] = [
    { id: "github", name: "GitHub", example: "octocat" },
    {
      ...{ id: "stackoverflow", name: "Stack Overflow" },
      example: "https://stackoverflow.com/users/22656/jon-skeet",
    },
  ];
  person: Person = structuredClone(nobody);
  about = "";
  skill = "";
  who: Record<Source, string> = { github: "", stackoverflow: "" };
  suggestions = signal<{ name: string; level: Level }[]>([]);
  dirty = signal(false);
  busy = signal(false);
  message = signal("");
  error = signal("");
  loaded = signal(false);
  editing = signal(false);
  journey = signal<Journey | null>(null);
  portrait = mine;
  /** Sent once for a picture and then forgotten. */
  email = "";
  name = signal("");
  private saved?: Settings;
  blank = () =>
    !this.about.trim() &&
    !this.journey()?.about &&
    !this.person.experience &&
    !this.person.skills.length &&
    !this.person.github &&
    !this.person.stackoverflow;
  /** What the author knows best comes first. */
  grouped = () =>
    this.levels.toReversed().flatMap((level) => {
      const names = this.person.skills
        .filter((s) => s.level === level)
        .map((s) => s.name);
      return names.length ? [{ level, names }] : [];
    });
  constructor() {
    void api<Settings>("settings")
      .then((s) => this.show(s))
      .catch(() => this.error.set("Could not load your profile."));
  }
  start() {
    this.message.set("");
    this.editing.set(true);
  }
  /** Leaves without saving what was typed. */
  stop() {
    if (this.saved) this.show(this.saved);
    this.message.set("");
    this.error.set("");
    this.editing.set(false);
  }
  async finish() {
    await this.save();
    if (!this.error()) this.editing.set(false);
  }
  private async paint(fn: () => Promise<Portrait & { problem?: string }>) {
    this.error.set("");
    this.message.set("");
    this.busy.set(true);
    try {
      const { problem, ...portrait } = await fn();
      if (problem) this.error.set(problem);
      else {
        mine.set(portrait);
        this.message.set("Picture changed");
      }
    } catch {
      this.error.set(
        demo
          ? "The demo cannot do this. It works in the installed app."
          : "Could not use this picture. Try a PNG, JPEG or WebP.",
      );
    } finally {
      this.busy.set(false);
    }
  }
  private keep = async (portrait: Portrait) =>
    (await api<Settings>("settings", { portrait })).portrait;
  picked(field: HTMLInputElement) {
    const [image] = field.files ?? [];
    field.value = "";
    if (!image) return;
    void this.paint(async () =>
      this.keep({
        ...{ seed: mine().seed, image: await upload(await redraw(image, 320)) },
      }),
    );
  }
  fetchPicture(source: PortraitSource, who: string) {
    if (this.busy() || !who.trim()) return;
    this.email = "";
    void this.paint(() => api("portrait", { source, who }));
  }
  reroll() {
    void this.paint(() => this.keep({ seed: crypto.randomUUID(), image: "" }));
  }
  private show(s: Settings) {
    this.saved = s;
    this.journey.set(s.journey);
    this.name.set(
      s.journey.name || s.person.github?.name || s.person.github?.login || "",
    );
    this.loaded.set(true);
    this.about = s.about;
    this.person = structuredClone(s.person);
    this.who = {
      github: s.person.github?.login ?? this.who.github,
      stackoverflow: s.person.stackoverflow?.url ?? this.who.stackoverflow,
    };
    this.dirty.set(false);
    this.suggestions.set(suggest(this.person));
  }
  changed() {
    this.dirty.set(true);
    this.message.set("");
    this.suggestions.set(suggest(this.person));
  }
  add(name: string, level: Level = "comfortable") {
    const clean = name.trim().toLowerCase();
    if (!clean || this.person.skills.length >= 60) return;
    if (!this.person.skills.some((s) => s.name === clean))
      this.person.skills.push({ name: clean, level });
    this.skill = "";
    this.changed();
  }
  addAll() {
    for (const { name, level } of this.suggestions()) this.add(name, level);
  }
  remove(index: number) {
    this.person.skills.splice(index, 1);
    this.changed();
  }
  async save(done = "Saved") {
    this.error.set("");
    try {
      const { about, person } = this;
      this.show(await api<Settings>("settings", { about, person }));
      this.message.set(done);
    } catch {
      this.error.set("Could not save");
    }
  }
  async bring(source: Source) {
    if (this.busy() || !this.who[source].trim()) return;
    this.error.set("");
    this.message.set("");
    this.busy.set(true);
    try {
      const found = await api<Partial<Person> & { problem?: string }>(
        "lookup",
        { source, who: this.who[source] },
      );
      if (found.problem) this.error.set(found.problem);
      else {
        Object.assign(this.person, found);
        await this.save("Imported");
      }
    } catch {
      this.error.set(
        demo
          ? "The demo cannot do this. It works in the installed app."
          : "Could not reach the site. Check your connection.",
      );
    } finally {
      this.busy.set(false);
    }
  }
  forget(source: Source) {
    this.person[source] = null;
    this.who[source] = "";
    void this.save("Removed");
  }
}
