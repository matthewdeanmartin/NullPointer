import { Component, computed, input, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { PromptName, Settings } from "../contracts/index.ts";
import { api } from "./api";
import { features } from "./features";
import { markdown } from "./markdown";
import { promptText } from "./prompts";
import { translate } from "./translations";

@Component({
  selector: "np-help",
  imports: [RouterLink],
  template: `
    <h1>{{ t("Help") }}</h1>
    <p>
      <a routerLink="/glossary">{{ t("Glossary: what the words mean") }}</a> ·
      <a routerLink="/meta">{{ t("Ask a voice about NullPointer") }}</a> ·
      <a routerLink="/doctor"
        ><strong>{{ t("Something wrong? See the doctor") }}</strong></a
      >
    </p>
    <div class="grid help">
      <div>
        <h2 id="features">{{ t("Find a feature") }}</h2>
        <input
          type="search"
          [attr.aria-label]="t('Find a feature')"
          [placeholder]="t('Try: connect, image, tag, undo')"
          [value]="term()"
          (input)="term.set($any($event.target).value)"
        />
        @for (g of found(); track g[0]) {
          <h3>{{ t(g[0]) }}</h3>
          <dl>
            @for (f of g[1]; track f.name) {
              <dt>
                @if (f.path !== undefined) {
                  <a
                    [routerLink]="f.path"
                    [fragment]="f.fragment"
                    [queryParams]="f.query"
                    >{{ t(f.name) }}</a
                  >
                } @else {
                  {{ t(f.name) }}
                }
                @if (f.isNew) {
                  <span class="pill">{{ t("New") }}</span>
                }
              </dt>
              <dd>{{ t(f.how) }}</dd>
            }
          </dl>
        } @empty {
          <p>{{ t("Nothing matches. Try another word.") }}</p>
        }
        <h2 id="path">{{ t("How a thread goes") }}</h2>
        <ol class="steps">
          @for (s of steps; track s[0]) {
            <li>
              <strong>{{ t(s[0]) }}</strong>
              <p>{{ t(s[1]) }}</p>
            </li>
          }
        </ol>
        <h2 id="types">{{ t("What each question type needs") }}</h2>
        <dl>
          @for (k of types; track k[0]) {
            <dt>{{ t(k[0]) }}</dt>
            <dd>{{ t(k[1]) }}</dd>
          }
        </dl>
        <h2 id="search">{{ t("Search") }}</h2>
        <dl>
          @for (k of operators; track k[0]) {
            <dt>
              <code>{{ k[0] }}</code>
            </dt>
            <dd>{{ t(k[1]) }}</dd>
          }
        </dl>
        @if (settings(); as s) {
          @for (n of shown; track n) {
            <h2 [id]="n">{{ t(text[n][0]) }}</h2>
            <p>
              {{ t(text[n][1]) }}
              {{
                t(
                  s.prompts[n] === s.defaults[n]
                    ? "This is the built-in text."
                    : "This is your edited text."
                )
              }}
              <a routerLink="/settings" fragment="prompts">{{ t("Edit") }}</a>
            </p>
            <div class="card" [innerHTML]="markdown(s.prompts[n])"></div>
          }
        }
        <h2 id="privacy">{{ t("What leaves this computer") }}</h2>
        <p>
          {{
            t(
              "Nothing until you ask a voice. Then it can read the thread, your other posted questions and your profile. Drafts and deleted posts stay hidden. Images become their descriptions."
            )
          }}
        </p>
        <h2 id="limits">{{ t("What a request costs") }}</h2>
        <p>
          {{
            t(
              "Ollama and test mode are free. OpenRouter charges your key, usually for several calls per turn. Claude and Codex count toward the plan or API account you signed in with. A voice gets a turn only when you ask, reply to it, name it or report that its answer failed."
            )
          }}
        </p>
      </div>
      <aside>
        <section>
          <h2>{{ t("On this page") }}</h2>
          @for (l of links; track l[0]) {
            <p>
              <a routerLink="/help" [fragment]="l[0]">{{ t(l[1]) }}</a>
            </p>
          }
        </section>
      </aside>
    </div>
  `,
})
export class Help {
  lang = input("en");
  t = (key: string) => translate(key, this.lang());
  markdown = markdown;
  text = promptText;
  shown: PromptName[] = [
    "review",
    "boundaries",
    "answer",
    "moderator",
    "judge",
    "peer",
    "closer",
  ];
  settings = signal<Settings | null>(null);
  term = signal("");
  found = computed(() => {
    const words = this.term().toLowerCase().split(/\s+/).filter(Boolean);
    return features
      .map(
        ([group, items]) =>
          [
            group,
            items.filter((f) => {
              const text = [f.name, f.how, this.t(f.name), this.t(f.how)]
                .join(" ")
                .toLowerCase();
              return words.every((w) => text.includes(w));
            }),
          ] as const,
      )
      .filter(([, items]) => items.length);
  });
  steps: [string, string][] = [
    ["Draft", "Everything you type is saved on this computer."],
    [
      "Posted",
      "Voices can read it once you ask one. You can also answer it yourself.",
    ],
    [
      "Waiting for you",
      "A voice asked for something. Reply in a comment and it carries on.",
    ],
    [
      "Answered",
      "Try it, then record what happened. If it did not work, the voice that wrote it tries again.",
    ],
    [
      "Verified",
      "You recorded that an answer worked. Accepting only marks your preferred one.",
    ],
  ];
  types: [string, string][] = [
    ["general", "One clear question and the constraints that matter."],
    [
      "debugging",
      "A minimal example, what happened, what you expected, and the exact error or timing.",
    ],
    ["concept", "A focused title can be enough."],
    ["comparison", "The options and how you will decide between them."],
  ];
  operators: [string, string][] = [
    ["sqlite locked", "Both words, in the title, question, a reply or a note."],
    ['"database is locked"', "Exactly this text, including punctuation."],
    [
      "-windows",
      "Leave out questions with this word. The minus also works before a filter.",
    ],
    ["[python]", "Questions with this tag or one of its synonyms."],
    [
      "is:verified",
      "Also answered, unanswered, accepted, unverified, saved, published, draft, submitted, waiting, duplicate, closed and deleted.",
    ],
    ["answers:>2", "By number of answers. Use a number, >, <, >= or <=."],
    ['pointer:"Home improvement"', "Questions under one Pointer."],
    ["type:debugging", "Also general, concept and comparison."],
  ];
  links: [string, string][] = [
    ["features", "Find a feature"],
    ["path", "How a thread goes"],
    ["types", "What each question type needs"],
    ["search", "Search"],
    ...this.shown.map((n): [string, string] => [n, promptText[n][0]]),
    ["privacy", "What leaves this computer"],
    ["limits", "What a request costs"],
  ];
  constructor() {
    void api<Settings>("settings")
      .then((s) => this.settings.set(s))
      .catch(() => {});
  }
}
