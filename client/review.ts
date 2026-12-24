import { Component, computed, inject, input, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import type { Post, Profile, Thread } from "../contracts/index.ts";
import type { Queues } from "../contracts/reputation.ts";
import { api, demo } from "./api";
import { markdown } from "./markdown";
import { Snippets } from "./snippets";
import { translate } from "./translations";
import { DestroyRef } from "@angular/core";

/** Work the archive has for its author, one queue at a time. */
@Component({
  selector: "np-review",
  imports: [FormsModule, RouterLink, Snippets],
  template: `
    <h1>{{ t("Review") }}</h1>
    @if (problem()) {
      <p class="warning" role="alert">{{ t(problem()) }}</p>
    }
    @if (queues(); as all) {
      <div class="segments">
        @for (n of names; track n[0]) {
          <button
            type="button"
            [attr.aria-pressed]="tab() === n[0]"
            (click)="tab.set(n[0])"
          >
            {{ t(n[1]) }} ({{ all[n[0]].length }})
          </button>
        }
      </div>
      @switch (tab()) {
        @case ("recall") {
          @if (question(); as q) {
            <article class="card stack">
              <h2 id="recall" tabindex="-1">{{ q.title }}</h2>
              <div [innerHTML]="markdown(q.body)"></div>
              @if (grade(); as g) {
                <p class="success" role="status">
                  <b>{{ g.score }}/10</b>
                  @if (g.author) {
                    · {{ g.author }}
                  }
                </p>
                <div [innerHTML]="markdown(g.feedback)"></div>
              }
              @if (shown()) {
                <h3>{{ t("Your attempt") }}</h3>
                <div [innerHTML]="markdown(attempt)"></div>
                <h3>{{ t("What worked") }}</h3>
                @for (a of solutions(); track a.id) {
                  <div class="inset" [npText]="a.body" [npLang]="lang()"></div>
                }
              } @else {
                <label
                  >{{ t("Answer it from memory")
                  }}<textarea
                    rows="7"
                    [(ngModel)]="attempt"
                    [disabled]="busy()"
                  ></textarea>
                </label>
              }
              <div class="row">
                @if (grade()) {
                  <button type="button" class="primary" (click)="next()">
                    {{ t("Next") }}
                  </button>
                  <a [routerLink]="['/q', q.id]">{{ t("View question") }}</a>
                } @else if (shown()) {
                  @for (s of selfScores; track s[0]) {
                    <button type="button" (click)="score(s[1])">
                      {{ t(s[0]) }}
                    </button>
                  }
                } @else {
                  @if (graders().length) {
                    <button
                      type="button"
                      class="primary"
                      [disabled]="busy() || !attempt.trim()"
                      (click)="ask()"
                    >
                      {{ t(busy() ? "Grading…" : "Grade my answer") }}
                    </button>
                    <select
                      [attr.aria-label]="t('Grader')"
                      [(ngModel)]="who"
                      [disabled]="busy()"
                    >
                      @for (p of graders(); track p.id) {
                        <option [value]="p.id">{{ p.name }}</option>
                      }
                    </select>
                  }
                  <button
                    type="button"
                    [disabled]="busy() || !attempt.trim()"
                    (click)="shown.set(true)"
                  >
                    {{ t("Show the answer and grade myself") }}
                  </button>
                  @if (all.recall.length > 1) {
                    <button
                      type="button"
                      class="link"
                      [disabled]="busy()"
                      (click)="skip()"
                    >
                      {{ t("Skip") }}
                    </button>
                  }
                }
              </div>
            </article>
          } @else if (!all.recall.length) {
            <p>
              {{ t("Nothing to remember today.") }}
              @if (all.next) {
                {{ t("The next one comes back on") }} {{ date(all.next) }}.
              } @else {
                {{ t("Solved questions come back here after a week.") }}
              }
            </p>
          }
        }
        @case ("waiting") {
          @for (i of all.waiting; track i.id) {
            <article class="event">
              <a [routerLink]="['/q', i.id]">{{ i.title }}</a>
            </article>
          } @empty {
            <p>{{ t("Nobody is waiting for you.") }}</p>
          }
        }
        @case ("closed") {
          @for (i of all.closed; track i.id) {
            <article class="event">
              <a [routerLink]="['/q', i.id]">{{ i.title }}</a>
            </article>
          } @empty {
            <p>{{ t("Nothing is closed.") }}</p>
          }
        }
        @case ("untried") {
          @for (i of all.untried; track i.answer) {
            <article class="event">
              <a [routerLink]="['/q', i.id]" [fragment]="i.answer">{{
                i.title
              }}</a>
              <br /><small>{{ i.author }}</small>
            </article>
          } @empty {
            <p>{{ t("You have tried every answer.") }}</p>
          }
        }
      }
    }
  `,
})
export class Review {
  lang = input("en");
  voices = input<Profile[]>([]);
  active = input("");
  t = (key: string) => translate(key, this.lang());
  date = (utc: string) =>
    new Date(utc.replace(" ", "T") + "Z").toLocaleDateString(this.lang(), {
      dateStyle: "medium",
    });
  markdown = markdown;
  names: [keyof Omit<Queues, "next">, string][] = [
    ["recall", "From memory"],
    ["waiting", "Waiting for you"],
    ["untried", "Answers to try"],
    ["closed", "Closed, to improve"],
  ];
  selfScores: [string, number][] = [
    ["I had it", 9],
    ["Partly", 6],
    ["I had forgotten", 2],
  ];
  queues = signal<Queues | null>(null);
  tab = signal<keyof Omit<Queues, "next">>("recall");
  question = signal<Thread | null>(null);
  grade = signal<Thread["recalls"][number] | null>(null);
  shown = signal(false);
  busy = signal(false);
  problem = signal("");
  attempt = "";
  who = "";
  // The demo's only voice never judges anything.
  graders = computed(() => (demo ? [] : this.voices().filter((p) => p.model)));
  solutions = computed(() => {
    const q = this.question()!;
    return q.posts.filter(
      (p: Post) =>
        !p.deleted &&
        !p.closed &&
        q.outcomes.find((o) => o.answer === p.id)?.result === "worked",
    );
  });
  private abort = new AbortController();
  private at = 0;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.abort.abort());
    void this.next();
  }
  private async work(fn: () => Promise<void>) {
    this.problem.set("");
    try {
      await fn();
    } catch {
      if (!this.abort.signal.aborted)
        this.problem.set("Could not complete the request.");
    }
  }
  next() {
    this.at = 0;
    return this.work(async () => {
      this.queues.set(await api<Queues>("review"));
      await this.open();
    });
  }
  skip() {
    this.at = (this.at + 1) % this.queues()!.recall.length;
    void this.work(() => this.open());
  }
  private async open() {
    const due = this.queues()!.recall[this.at];
    this.attempt = "";
    this.grade.set(null);
    this.shown.set(false);
    this.question.set(due ? await api<Thread>("q/" + due.id) : null);
  }
  score(score: number) {
    void this.work(async () => {
      const { id } = this.question()!;
      await api(`q/${id}/recall`, { attempt: this.attempt, score });
      await this.next();
    });
  }
  ask() {
    this.busy.set(true);
    void this.work(async () => {
      const { id, recalls } = this.question()!;
      const who = this.who || this.active();
      let q = await api<Thread>(`q/${id}/recall`, {
        ...{ attempt: this.attempt, who },
      });
      const { key } = q.runs.find((r) => r.role === "grader")!;
      while (q.runs.find((r) => r.key === key)?.state === "running") {
        await api("events/" + key, undefined, this.abort.signal);
        q = await api<Thread>("q/" + id);
      }
      this.question.set(q);
      const [newest] = q.recalls;
      if (newest && q.recalls.length > recalls.length) {
        this.grade.set(newest);
        this.shown.set(true);
      } else
        this.problem.set(
          q.runs.find((r) => r.key === key)?.error ||
            "No grade came back. Try again or grade yourself.",
        );
    }).finally(() => this.busy.set(false));
  }
}
