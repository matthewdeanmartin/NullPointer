import { Component, computed, input, signal } from "@angular/core";
import type { Shape } from "../contracts/hats.ts";
import type { Portrait } from "../contracts/roles.ts";
import { imageSource } from "./api";
import { HatPicture } from "./season";

/** The author's own. The page sets it when it loads the account. */
export const mine = signal<Portrait>({ seed: "you", image: "" });

/** The same text always gives the same numbers. */
export function draws(text: string) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return (choices: number) => {
    // Xorshift, so that each draw differs from the last.
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) % choices;
  };
}
/** Background and head. Dark on light, so both show in any theme. */
const paints = [
  ["#cfe8e6", "#0b6464"],
  ["#d6e4f7", "#1f4e8c"],
  ["#e6dcf5", "#5f3d9c"],
  ["#fbe3c8", "#94500b"],
  ["#f8d9dc", "#98283b"],
  ["#dcebcf", "#3e6b1f"],
  ["#f6ebb8", "#725b00"],
  ["#e2e2ea", "#454a63"],
] as const;
const heads = [
  "M10 15h20v16H10z",
  "M14 14h12a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5H14a5 5 0 0 1-5-5v-7a5 5 0 0 1 5-5z",
  "M13 14h14l4 6v11H9V20z",
  "M9 31V22a11 9 0 0 1 22 0v9z",
];
const antennas = [
  "M20 14V8M18 7h4",
  "M15 14l-3-6M25 14l3-6",
  "M20 14v-3l-3-2 6-2-3-2",
  "M16 14V9h8v5",
];
const eyes = [
  "M14 20h3v3h-3zM23 20h3v3h-3z",
  "M13 21.500a2 2 0 1 0 4 0a2 2 0 1 0-4 0M23 21.500a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  "M13 20h14v3H13z",
  "M13 22h5v1.500h-5zM22 20h4v4h-4z",
];
const mouths = [
  "M15 27h10",
  "M15 26q5 3 10 0",
  "M14 27h2m2 0h2m2 0h2m1 0h1",
  "M17 26h6v2h-6z",
];
/** A robot head for a voice without a picture of its own. Drawn for this app. */
export function robot(id: string) {
  const draw = draws("robot " + id);
  const pick = <T>(from: readonly T[]) => from[draw(from.length)]!;
  const [back, ink] = pick(paints);
  return {
    ...{ back, ink, head: pick(heads), antenna: pick(antennas) },
    ...{ eyes: pick(eyes), mouth: pick(mouths) },
  };
}
/** Five by five and the same on both sides, for a person without a picture. */
export function pattern(seed: string) {
  const draw = draws("person " + seed);
  const [back, ink] = paints[draw(paints.length)]!;
  let d = "";
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++)
      if (draw(2))
        for (const at of new Set([x, 4 - x]))
          d += `M${7.5 + at * 5} ${7.5 + y * 5}h5v5h-5z`;
  // An empty square would look broken.
  return { back, ink, d: d || "M12.500 12.500h15v15h-15z" };
}
/** A picture beside a name that is already there, so it is not read out. */
@Component({
  selector: "np-avatar",
  imports: [HatPicture],
  host: { "[style.--size.px]": "size()" },
  template: `
    @if (!bot() && picture()) {
      <img [src]="picture()" alt="" />
    } @else {
      <svg viewBox="0 0 40 40" aria-hidden="true">
        @if (bot() === "openrouter") {
          <!-- OpenRouter's own mark, unchanged. See legal_and_tos/README.md. -->
          <svg:path fill="#fff" d="M0 0h40v40H0z" />
          <svg:svg
            x="7"
            y="10.730"
            width="26"
            height="18.540"
            [attr.viewBox]="'0 0 1024 730'"
          >
            <svg:path
              fill="#7624F4"
              d="M795.893 0C915.776 0 1012.95 97.9963 1012.95 218.88C1012.95 339.764 915.776 437.76 795.893 437.76L1011.2 654.869C1038.55 682.447 1019.18 729.6 980.504 729.6H361.77C161.97 729.6 0 566.273 0 364.8C0 163.327 161.97 0 361.77 0L795.893 0ZM361.77 145.92C241.89 145.92 144.708 243.916 144.708 364.8C144.708 485.684 241.89 583.68 361.77 583.68C481.649 583.68 578.831 485.684 578.831 364.8C578.831 243.916 481.649 145.92 361.77 145.92Z"
            />
          </svg:svg>
        } @else if (face(); as f) {
          <svg:path [attr.fill]="f.back" d="M0 0h40v40H0z" />
          <svg:path [attr.fill]="f.ink" [attr.d]="f.head" />
          <svg:path
            fill="none"
            stroke-width="2"
            [attr.stroke]="f.ink"
            [attr.d]="f.antenna"
          />
          <svg:path [attr.fill]="f.back" [attr.d]="f.eyes" />
          <svg:path
            fill="none"
            stroke-width="1.6"
            [attr.stroke]="f.back"
            [attr.d]="f.mouth"
          />
        } @else {
          <svg:path [attr.fill]="square().back" d="M0 0h40v40H0z" />
          <svg:path [attr.fill]="square().ink" [attr.d]="square().d" />
        }
      </svg>
    }
    @if (hat(); as shape) {
      <np-hat [shape]="shape" [name]="hatName()" [lang]="lang()" />
    }
  `,
})
export class Avatar {
  /** A voice, or nothing for the author. */
  bot = input<string | null>(null);
  size = input(32);
  hat = input<Shape>();
  hatName = input("");
  lang = input("en");
  picture = computed(() => {
    const { image } = mine();
    return image && imageSource(image);
  });
  face = computed(() => {
    const bot = this.bot();
    // Socrates looks the same in the demo and in test mode.
    return bot ? robot(bot === "practice" ? "socrates" : bot) : null;
  });
  square = computed(() => pattern(mine().seed));
}
