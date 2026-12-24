import { Component, effect, input, output, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import type { Similar, Site } from "../contracts/index.ts";
import { api } from "./api";
import { translate } from "./translations";

@Component({
  selector: "np-similar",
  imports: [RouterLink],
  template: `@if (found().length) {
    <div
      class="similar"
      role="region"
      [attr.aria-label]="t('You may have asked this before')"
    >
      <h2>{{ t("You may have asked this before") }}</h2>
      @for (s of found(); track s.id) {
        <div class="event">
          <a
            [routerLink]="['/q', s.id]"
            [fragment]="s.hit"
            target="_blank"
            rel="noopener"
            >{{ s.title }}</a
          >
          <div class="row">
            <small
              ><b [class.proved]="s.verified">{{ t(state(s)) }}</b> ·
              {{ s.pointer }}</small
            >
            <div class="grow"></div>
            @if (picking()) {
              <button type="button" (click)="same.emit(s.id)">
                {{ t("This is the same question") }}
              </button>
            } @else if (linked().includes(s.id)) {
              <small>{{ t("Linked") }}</small>
            } @else {
              <button type="button" class="link" (click)="link.emit(s.id)">
                {{ t("Link as related") }}
              </button>
            }
            @if (!picking()) {
              <button type="button" class="link" (click)="same.emit(s.id)">
                {{ t("Same question, discard this draft") }}
              </button>
            }
          </div>
        </div>
      }
    </div>
  }`,
})
export class SimilarQuestions {
  text = input("");
  except = input("");
  area = input<Site>("main");
  lang = input("en");
  linked = input<string[]>([]);
  /** Only choose the question that a posted one repeats. */
  picking = input(false);
  link = output<string>();
  same = output<string>();
  found = signal<Similar[]>([]);
  t = (key: string) => translate(key, this.lang());
  constructor() {
    effect((clean) => {
      const text = this.text().trim();
      const except = this.except();
      if (text.length < 4) {
        this.found.set([]);
        return;
      }
      const abort = new AbortController();
      const timer = setTimeout(
        () =>
          void api<Similar[]>(
            "similar",
            { text, except, site: this.area() },
            abort.signal,
          )
            .then((list) => this.found.set(list))
            // Suggestions are optional. Never interrupt writing for them.
            .catch(() => {}),
        300,
      );
      clean(() => {
        clearTimeout(timer);
        abort.abort();
      });
    });
  }
  state(s: Similar) {
    return s.verified
      ? "Has a verified answer"
      : s.accepted
        ? "Has an accepted answer"
        : s.count
          ? "Has answers"
          : "No answers yet";
  }
}
