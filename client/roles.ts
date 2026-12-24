import { Component, computed, input, output, signal } from "@angular/core";
import { maxAnswerers, moderatorOf, starters } from "../contracts/roles.ts";
import type { Profile, Settings } from "../contracts/index.ts";
import { api, demo } from "./api";
import { Avatar } from "./avatar";
import { load, save, settings } from "./settings";
import { translate } from "./translations";

/** Which voice does what. Answering and moderating need not be the same one. */
@Component({
  selector: "np-roles",
  imports: [Avatar],
  template: `
    @if (settings(); as s) {
      @if (s.testing) {
        <p>
          {{
            t(
              "Test mode is on, so Socrates plays every part. Your choices are kept for when you turn it off."
            )
          }}
        </p>
      } @else {
        <p>
          {{
            t(
              "Everyone ticked under Answers gets a turn when you choose Post and ask, without seeing the others. Each turn counts toward that voice's limits or cost."
            )
          }}
        </p>
        <table class="roles">
          <thead>
            <tr>
              <th scope="col">{{ t("Voice") }}</th>
              <th scope="col">{{ t("Answers") }}</th>
              <th scope="col">{{ t("Moderates") }}</th>
              <th scope="col">{{ t("Reviews answers") }}</th>
              <th scope="col">{{ t("Votes to close") }}</th>
            </tr>
          </thead>
          <tbody>
            @for (p of rows(); track p.id) {
              <tr>
                <th scope="row">
                  <span class="who">
                    <np-avatar [bot]="p.id" [size]="28" />
                    <span
                      >{{ p.name }}<br /><small>{{
                        p.model || t(starters[p.id] ? "Off" : "Not set up")
                      }}</small></span
                    >
                  </span>
                </th>
                @if (!p.model && !starters[p.id]) {
                  <td colspan="4">
                    <button type="button" (click)="setUp.emit(p)">
                      {{ t("Set up") }} {{ p.name }}
                    </button>
                  </td>
                } @else {
                  <td>
                    <input
                      type="checkbox"
                      [attr.aria-label]="t('Answers') + ': ' + p.name"
                      [checked]="s.answering.includes(p.id)"
                      [disabled]="full(s.answering, p.id, most)"
                      (change)="answer(p)"
                    />
                  </td>
                  <td>
                    <input
                      type="radio"
                      name="moderator"
                      [attr.aria-label]="t('Moderates') + ': ' + p.name"
                      [checked]="moderator()?.id === p.id"
                      (change)="moderate(p)"
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      [attr.aria-label]="t('Reviews answers') + ': ' + p.name"
                      [checked]="
                        s.peer.mode !== 'off' && s.peer.voices.includes(p.id)
                      "
                      [disabled]="full(s.peer.voices, p.id, 5)"
                      (change)="review(p)"
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      [attr.aria-label]="t('Votes to close') + ': ' + p.name"
                      [checked]="
                        s.closing.on && s.closing.voices.includes(p.id)
                      "
                      [disabled]="full(s.closing.voices, p.id, 5)"
                      (change)="vote(p)"
                    />
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
        <p>
          @if (moderator()) {
            <button type="button" class="link" (click)="moderate()">
              {{ t("Have nobody moderate") }}
            </button>
          } @else {
            <small>{{ t("Nobody moderates until you choose someone.") }}</small>
          }
          <span role="status">{{ t(message()) }}</span>
        </p>
      }
    }
  `,
})
export class Roles {
  lang = input("en");
  voices = input<Profile[]>([]);
  /** Something was saved, so the rest of the page can catch up. */
  changed = output();
  /** This one needs more than a tick, such as the name of a local model. */
  setUp = output<Profile>();
  starters = starters;
  settings = settings;
  most = maxAnswerers;
  message = signal("");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  ready = computed(() => this.voices().filter((p) => p.model));
  /** Everyone, so that nobody is missing without a word. */
  rows = computed(() => (demo ? this.ready() : this.voices()));
  moderator = computed(() => {
    const s = settings();
    return s && moderatorOf(this.voices(), s.moderation.voice);
  });
  constructor() {
    void load().catch(() => {});
  }
  full(chosen: string[], id: string, most: number) {
    return chosen.length >= most && !chosen.includes(id);
  }
  toggled(chosen: string[], id: string) {
    // Leaves out voices that no longer exist.
    const known = chosen.filter((c) => this.voices().some((p) => p.id === c));
    return known.includes(id) ? known.filter((c) => c !== id) : [...known, id];
  }
  /** An app that is installed needs only a model, so a tick chooses one. */
  private async with(p: Profile | undefined, change: () => Partial<Settings>) {
    this.message.set("");
    let ok = true;
    if (p && !p.model)
      ok = await api("profile", { ...p, model: starters[p.id] }).then(
        () => true,
        () => false,
      );
    ok &&= await save(change());
    this.message.set(
      ok
        ? "Saved"
        : demo
          ? "The demo cannot do this. It works in the installed app."
          : "Could not save",
    );
    // Also after a refusal, so the boxes show what is really so.
    if (!ok) await load().catch(() => {});
    this.changed.emit();
  }
  answer(p: Profile) {
    void this.with(p, () => ({
      answering: this.toggled(settings()!.answering, p.id),
    }));
  }
  moderate(p?: Profile) {
    void this.with(p, () => ({
      moderation: { ...settings()!.moderation, voice: p?.id ?? "" },
    }));
  }
  /** Ticking a name is enough to turn it on, but only for when it is asked. */
  review(p: Profile) {
    void this.with(p, () => {
      const { peer } = settings()!;
      const voices = this.toggled(peer.mode === "off" ? [] : peer.voices, p.id);
      const mode = !voices.length
        ? "off"
        : peer.mode === "off"
          ? "asked"
          : peer.mode;
      return { peer: { ...peer, voices, mode } };
    });
  }
  vote(p: Profile) {
    void this.with(p, () => {
      const { closing } = settings()!;
      const voices = this.toggled(closing.on ? closing.voices : [], p.id);
      return { closing: { ...closing, voices, on: voices.length > 0 } };
    });
  }
}
