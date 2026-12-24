import { Component, input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { translate } from "./translations";

/** What the words mean. Kept apart from Help, which says how to do things. */
export const terms: [term: string, meaning: string, path?: string][] = [
  [
    "Accepted",
    "You prefer this answer. You can accept several. It says nothing about trying it.",
  ],
  [
    "Bounty",
    "Reputation you spend on a stuck question. One voice gets a turn with every failed attempt in view.",
  ],
  [
    "Card",
    "A text about a voice's character and expertise. It is sent with every turn.",
    "/users",
  ],
  [
    "Closed",
    "A closed answer is folded away with a reason. A closed question gets no answers until it is opened.",
  ],
  [
    "Closer",
    "A voice that votes on whether a question stays open. Off until you turn it on.",
    "/settings",
  ],
  [
    "Independent answers",
    "Several voices answer at once and none sees the others.",
  ],
  [
    "Meta",
    "The basement. Questions about NullPointer itself, kept apart from everything else.",
    "/meta",
  ],
  [
    "Moderator",
    "A voice that helps you improve a question. It votes for it when it is fine, and never answers it.",
  ],
  [
    "Outcome",
    "What happened when you tried an answer: it worked, partly worked or failed.",
  ],
  [
    "Peer review",
    "Voices grade each other's answers with a rubric. Off until you turn it on.",
    "/settings",
  ],
  [
    "Pointer",
    "The broad topic of a question, such as Programming or Cooking. Each question has one. Tags are finer, and there can be many.",
  ],
  [
    "Test mode",
    "Socrates, a short script, plays every voice so you can look around. Turn it on under Settings.",
  ],
  [
    "Private",
    "On this computer, in your NullPointer. Nothing is public until you publish it.",
  ],
  [
    "Reputation",
    "Points for you and for voices, counted from votes, accepted answers and outcomes.",
    "/profile",
  ],
  [
    "Review",
    "Your queues: solved questions to answer again from memory, answers to try, and replies you owe.",
    "/review",
  ],
  ["RoHATSu", "Hat season, December 8 to January 6.", "/hats"],
  [
    "Tag",
    "A small label such as python. You can watch, ignore and merge tags.",
    "/tags",
  ],
  [
    "Turn",
    "One visit by a voice. It reads the thread, does something and leaves. It remembers nothing afterwards.",
  ],
  [
    "Verified",
    "You tried an answer and recorded that it worked. This is the strongest sign here.",
  ],
  [
    "Voice",
    "A model with a name, and maybe a character. Claude can be two voices.",
    "/users",
  ],
];
@Component({
  selector: "np-glossary",
  imports: [RouterLink],
  template: `
    <a routerLink="/help">← {{ t("Help") }}</a>
    <h1>{{ t("Glossary") }}</h1>
    <p>{{ t("What the words here mean.") }}</p>
    <dl class="glossary">
      @for (w of terms(); track w[0]) {
        <dt [id]="w[0]">
          @if (w[2]) {
            <a [routerLink]="w[2]">{{ t(w[0]) }}</a>
          } @else {
            {{ t(w[0]) }}
          }
        </dt>
        <dd>{{ t(w[1]) }}</dd>
      }
    </dl>
  `,
})
export class Glossary {
  lang = input("en");
  t = (key: string) => translate(key, this.lang());
  terms = () =>
    [...terms].sort((a, b) =>
      this.t(a[0]).localeCompare(this.t(b[0]), this.lang()),
    );
}
