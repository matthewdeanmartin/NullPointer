import { Component, computed, input, output, signal } from "@angular/core";
import { maxAnswerers, moderatorOf } from "../contracts/roles.ts";
import type { Profile, Settings } from "../contracts/index.ts";
import { demo } from "./api";
import { Avatar } from "./avatar";
import { load, save, settings } from "./settings";
import { translate } from "./translations";

/** Which voice does what. Answering and moderating need not be the same one. */
@Component({
  selector: "np-roles",
  imports: [Avatar],
  template: `
    @if (settings(); as s) {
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
          @for (p of ready(); track p.id) {
            <tr>
              <th scope="row">
                <span class="who">
                  <np-avatar [bot]="p.id" [size]="28" />
                  <span
                    >{{ p.name }}<br /><small>{{ p.model }}</small></span
                  >
                </span>
              </th>
              <td>
                <input
                  type="checkbox"
                  [attr.aria-label]="t('Answers') + ': ' + p.name"
                  [checked]="s.answering.includes(p.id)"
                  [disabled]="full(s.answering, p.id, most)"
                  (change)="set({ answering: toggled(s.answering, p.id) })"
                />
              </td>
              <td>
                <input
                  type="radio"
                  name="moderator"
                  [attr.aria-label]="t('Moderates') + ': ' + p.name"
                  [checked]="moderator()?.id === p.id"
                  (change)="moderate(p.id)"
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
                  (change)="review(p.id)"
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  [attr.aria-label]="t('Votes to close') + ': ' + p.name"
                  [checked]="s.closing.on && s.closing.voices.includes(p.id)"
                  [disabled]="full(s.closing.voices, p.id, 5)"
                  (change)="vote(p.id)"
                />
              </td>
            </tr>
          }
        </tbody>
      </table>
      <p>
        <small>
          @if (s.moderation.voice) {
            <button type="button" class="link" (click)="moderate('')">
              {{ t("Choose the moderator automatically") }}
            </button>
          } @else {
            {{
              t(
                "The moderator is chosen automatically: a voice that answers, and Claude or Codex only if there is no other."
              )
            }}
          }
        </small>
        <span role="status">{{ t(message()) }}</span>
      </p>
    }
  `,
})
export class Roles {
  lang = input("en");
  voices = input<Profile[]>([]);
  /** Something was saved, so the rest of the page can catch up. */
  changed = output();
  settings = settings;
  most = maxAnswerers;
  message = signal("");
  t = (key: string) => (key ? translate(key, this.lang()) : "");
  ready = computed(() => this.voices().filter((p) => p.model));
  moderator = computed(() => {
    const s = settings();
    return s && moderatorOf(this.voices(), s.moderation.voice, s.answering);
  });
  constructor() {
    void load().catch(() => {});
  }
  full(chosen: string[], id: string, most: number) {
    return chosen.length >= most && !chosen.includes(id);
  }
  toggled(chosen: string[], id: string) {
    // Leaves out voices that no longer exist.
    const known = chosen.filter((c) => this.ready().some((p) => p.id === c));
    return known.includes(id) ? known.filter((c) => c !== id) : [...known, id];
  }
  moderate(voice: string) {
    this.set({ moderation: { ...settings()!.moderation, voice } });
  }
  /** Ticking a name is enough to turn it on, but only for when it is asked. */
  review(id: string) {
    const { peer } = settings()!;
    const voices = this.toggled(peer.mode === "off" ? [] : peer.voices, id);
    const mode = !voices.length
      ? "off"
      : peer.mode === "off"
        ? "asked"
        : peer.mode;
    this.set({ peer: { ...peer, voices, mode } });
  }
  vote(id: string) {
    const { closing } = settings()!;
    const voices = this.toggled(closing.on ? closing.voices : [], id);
    this.set({ closing: { ...closing, voices, on: voices.length > 0 } });
  }
  set(change: Partial<Settings>) {
    this.message.set("");
    void save(change).then((ok) => {
      this.message.set(
        ok
          ? "Saved"
          : demo
            ? "The demo cannot do this. It works in the installed app."
            : "Could not save",
      );
      this.changed.emit();
    });
  }
}
