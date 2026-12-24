import { Component, computed, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import type { Settings } from "../contracts/index.ts";
import {
  inOrder,
  stops,
  unknown,
  type Article,
  type Journey,
  type Stop,
} from "../contracts/journey.ts";
import { api } from "./api";
import { Editor } from "./editor";
import { Snippets } from "./snippets";
import { translate } from "./translations";

const kindNames = {
  job: "Job",
  project: "Project",
  school: "Education",
  talk: "Talk",
  moment: "Moment",
};
/** Who you are, where you have been, and your own posts. */
@Component({
  selector: "np-journey",
  imports: [Editor, FormsModule, RouterLink, Snippets],
  template: `
    @if (writing(); as a) {
      <a routerLink="/journey" (click)="writing.set(null)"
        >← {{ t("Journey") }}</a
      >
      <h1>{{ t(isNew() ? "Write a post" : "Edit post") }}</h1>
      <form class="card stack" (ngSubmit)="save(a, true)">
        <label
          >{{ t("Title")
          }}<input
            name="title"
            required
            maxlength="400"
            [(ngModel)]="a.title"
            [placeholder]="t('Hello world, here is who I am')"
        /></label>
        <np-editor
          name="body"
          [label]="t('Post') + ' · Markdown'"
          [rows]="14"
          [lang]="lang()"
          [(ngModel)]="a.body"
        />
        <div class="row">
          <button class="primary" [disabled]="!a.title.trim()">
            {{ t("Post") }}
          </button>
          <button
            type="button"
            [disabled]="!a.title.trim()"
            (click)="save(a, false)"
          >
            {{ t("Keep as a draft") }}
          </button>
          <button type="button" class="link" (click)="writing.set(null)">
            {{ t("Cancel") }}
          </button>
        </div>
      </form>
    } @else if (reading(); as a) {
      <a routerLink="/journey">← {{ t("Journey") }}</a>
      <article class="post">
        <h1>{{ a.title }}</h1>
        <p>
          <small
            >{{ date(a.created) }}
            @if (!a.posted) {
              · {{ t("draft") }}
            }
          </small>
        </p>
        <div [npText]="a.body" [npLang]="lang()"></div>
        <div class="row">
          <button type="button" (click)="edit(a)">{{ t("Edit") }}</button>
          <button type="button" class="link" (click)="remove(a)">
            {{ t("Delete") }}
          </button>
        </div>
      </article>
    } @else if (editing()) {
      <h1>{{ t("Edit your journey") }}</h1>
      <form class="stack" (ngSubmit)="saveJourney()">
        <fieldset class="card stack">
          <legend>{{ t("Who you are") }}</legend>
          <label
            >{{ t("Name")
            }}<input name="name" maxlength="200" [(ngModel)]="form.name"
          /></label>
          <label
            >{{ t("In one line")
            }}<input
              name="headline"
              maxlength="200"
              [(ngModel)]="form.headline"
              [placeholder]="t('I make old systems talk to new ones')"
          /></label>
          <label
            >{{ t("Where")
            }}<input name="place" maxlength="200" [(ngModel)]="form.place"
          /></label>
          <np-editor
            name="about"
            [label]="t('About you') + ' · Markdown'"
            [rows]="6"
            [lang]="lang()"
            [(ngModel)]="form.about"
          />
          <label
            >{{ t("Links, one per line: name, then address")
            }}<textarea
              name="links"
              rows="3"
              [(ngModel)]="links"
              placeholder="GitHub https://github.com/octocat"
            ></textarea>
          </label>
        </fieldset>
        <fieldset class="card stack">
          <legend>{{ t("Looking for work") }}</legend>
          <label
            ><input
              type="checkbox"
              name="seeking"
              [(ngModel)]="form.seeking.on"
            />
            {{ t("I am open to work") }}</label
          >
          @if (form.seeking.on) {
            <label
              >{{ t("What you are looking for")
              }}<textarea
                name="seekingText"
                rows="3"
                maxlength="2000"
                [(ngModel)]="form.seeking.text"
              ></textarea>
            </label>
          }
          <small>{{
            t(
              "Only you see this here. When you publish your site, you choose again whether it goes along."
            )
          }}</small>
        </fieldset>
        <h2>{{ t("Stops along the way") }}</h2>
        @for (s of form.stops; track s.id) {
          <fieldset class="card stack">
            <legend>{{ s.title || t("New stop") }}</legend>
            <div class="row">
              <label
                >{{ t("Kind")
                }}<select [name]="'kind' + s.id" [(ngModel)]="s.kind">
                  @for (k of kinds; track k) {
                    <option [value]="k">{{ t(names[k]) }}</option>
                  }
                </select></label
              >
              <label class="grow"
                >{{ t("Title")
                }}<input
                  required
                  maxlength="200"
                  [name]="'title' + s.id"
                  [(ngModel)]="s.title"
              /></label>
            </div>
            <label
              >{{ t("Where")
              }}<input
                maxlength="200"
                [name]="'place' + s.id"
                [(ngModel)]="s.place"
            /></label>
            <div class="row">
              <label
                >{{ t("From")
                }}<input
                  pattern="\\d{4}(-(0[1-9]|1[0-2]))?"
                  placeholder="2021-03"
                  [name]="'from' + s.id"
                  [(ngModel)]="s.from"
              /></label>
              <label
                >{{ t("To, or empty for now")
                }}<input
                  pattern="\\d{4}(-(0[1-9]|1[0-2]))?"
                  placeholder="2024"
                  [name]="'to' + s.id"
                  [(ngModel)]="s.to"
              /></label>
            </div>
            <label
              >{{ t("Address")
              }}<input
                type="url"
                placeholder="https://"
                [name]="'url' + s.id"
                [(ngModel)]="s.url"
            /></label>
            <label
              >{{ t("What happened")
              }}<textarea
                rows="3"
                maxlength="4000"
                [name]="'text' + s.id"
                [(ngModel)]="s.text"
              ></textarea>
            </label>
            <div>
              <button type="button" class="link" (click)="drop(s)">
                {{ t("Remove") }}
              </button>
            </div>
          </fieldset>
        }
        <div class="row">
          <button type="button" (click)="add()">{{ t("Add a stop") }}</button>
          <div class="grow"></div>
          <button class="primary">{{ t("Save") }}</button>
          <button type="button" (click)="editing.set(false)">
            {{ t("Cancel") }}
          </button>
        </div>
      </form>
    } @else {
      <div class="row titlebar">
        <h1>{{ me().name || t("Your journey") }}</h1>
        <div class="grow"></div>
        <button type="button" (click)="change()">{{ t("Edit") }}</button>
        <button type="button" class="primary" (click)="edit()">
          {{ t("Write a post") }}
        </button>
      </div>
      @if (me().headline) {
        <p class="lead">{{ me().headline }}</p>
      }
      <p>
        @if (me().place) {
          {{ me().place }}
        }
        @for (l of me().links; track l.url) {
          · <a [href]="l.url" rel="me noopener noreferrer">{{ l.label }}</a>
        }
      </p>
      @if (me().seeking.on) {
        <section class="open">
          <h2>{{ t("Open to work") }}</h2>
          <div [npText]="me().seeking.text" [npLang]="lang()"></div>
        </section>
      }
      @if (me().about) {
        <div [npText]="me().about" [npLang]="lang()"></div>
      } @else {
        <p>
          {{
            t(
              "This is your page: who you are, where you have been and what you have to say. It is private until you publish it."
            )
          }}
        </p>
      }
      <h2>{{ t("Posts") }}</h2>
      @for (a of articles(); track a.id) {
        <article class="event">
          <a routerLink="/journey" [queryParams]="{ post: a.slug }"
            ><b>{{ a.title }}</b></a
          ><br /><small
            >{{ date(a.created) }}
            @if (!a.posted) {
              · {{ t("draft") }}
            }
          </small>
        </article>
      } @empty {
        <p>{{ t("Nothing yet. A good first one says who you are.") }}</p>
      }
      <h2>{{ t("The way here") }}</h2>
      <ol class="path">
        @for (s of path(); track s.id) {
          <li [class.now]="!s.to && s.kind !== 'moment'">
            <small
              >{{ s.from }}
              @if (s.kind !== "moment" && (s.from || s.to)) {
                – {{ s.to || t("now") }}
              }
              · {{ t(names[s.kind]) }}</small
            >
            <h3>
              @if (s.url) {
                <a [href]="s.url" rel="noopener noreferrer">{{ s.title }}</a>
              } @else {
                {{ s.title }}
              }
            </h3>
            @if (s.place) {
              <p>{{ s.place }}</p>
            }
            <div [npText]="s.text" [npLang]="lang()"></div>
          </li>
        } @empty {
          <li>{{ t("Add jobs, projects and moments that mattered.") }}</li>
        }
      </ol>
      <p>
        <a routerLink="/publish">{{ t("Publish your site") }} →</a>
      </p>
    }
    <p role="status">{{ t(message()) }}</p>
  `,
})
export class JourneyPage {
  lang = input("en");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  date = (utc: string) =>
    new Date(utc.replace(" ", "T") + "Z").toLocaleDateString(this.lang(), {
      dateStyle: "long",
    });
  kinds = stops;
  names = kindNames;
  me = signal<Journey>(unknown);
  articles = signal<Article[]>([]);
  editing = signal(false);
  writing = signal<{ id: string; title: string; body: string } | null>(null);
  isNew = signal(false);
  message = signal("");
  form: Journey = structuredClone(unknown);
  links = "";
  path = computed(() => inOrder(this.me().stops));
  private router = inject(Router);
  private query = toSignal(inject(ActivatedRoute).queryParamMap);
  reading = computed(() => {
    const slug = this.query()?.get("post");
    return this.articles().find((a) => a.slug === slug);
  });
  constructor() {
    void this.work(async () => {
      const [settings, articles] = await Promise.all([
        api<Settings>("settings"),
        api<Article[]>("articles"),
      ]);
      this.me.set(settings.journey);
      this.articles.set(articles);
    });
  }
  private async work(fn: () => Promise<void>) {
    this.message.set("");
    await fn().catch(() => {
      this.message.set("Could not save. Check the dates and addresses.");
    });
  }
  change() {
    this.form = structuredClone(this.me());
    this.links = this.form.links.map((l) => `${l.label} ${l.url}`).join("\n");
    this.editing.set(true);
  }
  add() {
    this.form.stops.unshift({
      ...{ id: crypto.randomUUID(), kind: "job", title: "", place: "" },
      ...{ from: "", to: "", text: "", url: "" },
    });
  }
  drop(s: Stop) {
    this.form.stops = this.form.stops.filter((x) => x !== s);
  }
  saveJourney() {
    void this.work(async () => {
      const links = this.links.split("\n").flatMap((line) => {
        const [, label, url] =
          /^\s*(.*?)\s*(https?:\/\/\S+)\s*$/.exec(line) ?? [];
        return url ? [{ label: label || new URL(url).hostname, url }] : [];
      });
      const { journey } = await api<Settings>("settings", {
        journey: { ...this.form, links },
      });
      this.me.set(journey);
      this.editing.set(false);
      this.message.set("Saved");
    });
  }
  edit(a?: Article) {
    this.isNew.set(!a);
    this.writing.set({
      ...{ id: a?.id ?? crypto.randomUUID(), title: a?.title ?? "" },
      body: a?.body ?? "",
    });
  }
  save(a: { id: string; title: string; body: string }, posted: boolean) {
    void this.work(async () => {
      const { id, title, body } = a;
      const all = await api<Article[]>("articles", { id, title, body, posted });
      this.articles.set(all);
      this.writing.set(null);
      await this.router.navigate(["/journey"], {
        queryParams: { post: all.find((x) => x.id === id)?.slug },
      });
    });
  }
  remove(a: Article) {
    if (!confirm(this.t("Delete this post? This cannot be undone."))) return;
    void this.work(async () => {
      this.articles.set(await api<Article[]>("articles/delete", { id: a.id }));
      await this.router.navigate(["/journey"]);
    });
  }
}
