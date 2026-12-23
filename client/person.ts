import { Component, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import type { Settings } from "../contracts/index.ts";
import {
  experiences,
  levels,
  nobody,
  suggest,
  type Level,
  type Person,
  type Source,
} from "../contracts/person.ts";
import { api, demo } from "./api";
import { translate } from "./translations";

@Component({
  selector: "np-person",
  imports: [FormsModule],
  template: `
    <p>
      {{
        t(
          "Voices read this before they answer, so they can skip what you know and explain what you do not."
        )
      }}
    </p>
    <div class="stack">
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
      <div class="row">
        <button
          type="button"
          class="primary"
          [disabled]="!dirty()"
          (click)="save()"
        >
          {{ t("Save") }}
        </button>
        <span role="status">{{ t(message()) }}</span>
      </div>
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
      @if (error()) {
        <p class="warning" role="alert">{{ t(error()) }}</p>
      }
    </div>
    @if (person.github; as g) {
      <article class="card">
        <div class="row">
          <h3 class="grow">
            <a [href]="g.url" target="_blank" rel="noopener noreferrer"
              >GitHub · {{ g.login }}</a
            >
          </h3>
          <button
            type="button"
            class="link"
            [attr.aria-label]="t('Remove') + ' GitHub'"
            (click)="forget('github')"
          >
            {{ t("Remove") }}
          </button>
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
          <h3 class="grow">
            <a [href]="o.url" target="_blank" rel="noopener noreferrer"
              >Stack Overflow · {{ o.name }}</a
            >
          </h3>
          <button
            type="button"
            class="link"
            [attr.aria-label]="t('Remove') + ' Stack Overflow'"
            (click)="forget('stackoverflow')"
          >
            {{ t("Remove") }}
          </button>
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
      example: "https://stackoverflow.com/users/…",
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
  constructor() {
    void api<Settings>("settings")
      .then((s) => this.show(s))
      .catch(() => this.error.set("Could not load your profile."));
  }
  private show(s: Settings) {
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
