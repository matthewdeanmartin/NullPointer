import { Component, computed, input } from "@angular/core";
import { diffWordsWithSpace } from "diff";
import { translate } from "./translations";

export interface Part {
  value: string;
  added: boolean;
  removed: boolean;
}
const gone = (value: string): Part => ({ value, removed: true, added: false });
const fresh = (value: string): Part => ({ value, added: true, removed: false });
/**
 * Marks single words in a small edit. When most of the text is new, that turns
 * into confetti, so a rewrite shows the old version and then the new one.
 */
export function compare(before: string, after: string): Part[] {
  const parts = diffWordsWithSpace(before, after, { timeout: 1000 });
  const size = (text: string) => text.replace(/\s/g, "").length;
  const kept = (parts ?? [])
    .filter((p) => !p.added && !p.removed)
    .reduce((n, p) => n + size(p.value), 0);
  const whole = !parts || kept < 0.6 * Math.min(size(before), size(after));
  return (
    whole
      ? [
          gone(before),
          ...(before && after
            ? [{ value: "\n\n", added: false, removed: false }]
            : []),
          fresh(after),
        ]
      : parts
  ).filter((p) => p.value);
}
/** Shows what was added and removed. Uses ins and del, so it reads without colour. */
@Component({
  selector: "np-changes",
  template: `@if (before() === after()) {
      <small>{{ t("No change") }}</small>
    } @else {
      <pre
        class="diff"
      >@for (p of parts(); track $index) {@if (p.added) {<ins>{{ p.value }}</ins>} @else if (p.removed) {<del>{{ p.value }}</del>} @else {<span>{{ p.value }}</span>}}</pre>
    }`,
})
export class Changes {
  before = input("");
  after = input("");
  lang = input("en");
  t = (key: string) => translate(key, this.lang());
  parts = computed(() => compare(this.before(), this.after()));
}
