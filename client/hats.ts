import { Component, computed, input, output } from "@angular/core";
import { RouterLink } from "@angular/router";
import { hats, voiceHats, type Hat, type HatRack } from "../contracts/hats.ts";
import type { Profile } from "../contracts/index.ts";
import { HatPicture, now, setSnow, snowing } from "./season";
import { translate } from "./translations";

/** The hat shop: what there is, what you have, and which one you wear. */
@Component({
  selector: "np-hats",
  imports: [HatPicture, RouterLink],
  template: `
    <h1>RoHATSu</h1>
    <p>
      {{
        t(
          "From December 8 to January 6, you and the voices earn hats for what you really do here. They are gone in January."
        )
      }}
    </p>
    @if (now() === "hats") {
      <p>
        <button
          type="button"
          [attr.aria-pressed]="snowing()"
          (click)="setSnow(!snowing())"
        >
          {{ t("Snow") }}
        </button>
      </p>
    } @else {
      <p>
        {{ t("Hats are packed away now. You can look at them any time in") }}
        <a routerLink="/settings" fragment="fun">{{ t("Settings") }}</a>.
      </p>
    }
    <h2>{{ t("Your hats") }} ({{ rack().mine.length }}/{{ all.length }})</h2>
    <ul class="tiles hats">
      @for (h of all; track h.name) {
        <li class="tile">
          <np-hat [shape]="h.shape" [lost]="!has(h)" [lang]="lang()" />
          <h3>{{ t(h.name) }}</h3>
          <p>
            {{
              h.secret && !has(h)
                ? t("A secret. You will know when you have it.")
                : t(h.how)
            }}
          </p>
          @if (has(h)) {
            <button
              type="button"
              [attr.aria-pressed]="worn() === h.name"
              [attr.aria-label]="
                t(worn() === h.name ? 'Wearing it' : 'Wear') + ': ' + t(h.name)
              "
              (click)="wear.emit(worn() === h.name ? '' : h.name)"
            >
              {{ t(worn() === h.name ? "Wearing it" : "Wear") }}
            </button>
          }
        </li>
      }
    </ul>
    <h2>{{ t("What the voices wear") }}</h2>
    <p>{{ t("Each voice wears its best hat. They did not ask for this.") }}</p>
    <ul class="plain">
      @for (v of dressed(); track v.name) {
        <li>
          <b>{{ v.name }}</b>
          @for (h of v.hats; track h.name) {
            <span class="hatLine">
              <np-hat [shape]="h.shape" [lang]="lang()" /> {{ t(h.name) }}
            </span>
          }
        </li>
      } @empty {
        <li>{{ t("No voice has a hat yet. Ask one something.") }}</li>
      }
    </ul>
    <h3>{{ t("How they earn them") }}</h3>
    <dl>
      @for (h of theirs; track h.name) {
        <dt>{{ t(h.name) }}</dt>
        <dd>{{ t(h.how) }}</dd>
      }
    </dl>
  `,
})
export class Hats {
  lang = input("en");
  rack = input.required<HatRack>();
  worn = input("");
  voices = input<Profile[]>([]);
  wear = output<string>();
  t = (key: string) => translate(key, this.lang());
  all = hats;
  theirs = voiceHats;
  now = now;
  snowing = snowing;
  setSnow = setSnow;
  has(h: Hat) {
    return this.rack().mine.includes(h.name);
  }
  dressed = computed(() =>
    this.voices().flatMap((p) => {
      const own = this.rack().voices[p.id] ?? [];
      return own.length
        ? [
            {
              name: p.name,
              hats: voiceHats.filter((h) => own.includes(h.name)),
            },
          ]
        : [];
    }),
  );
}
