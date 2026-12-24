import { Component, computed, input, signal } from "@angular/core";
import { season, type Shape } from "../contracts/hats.ts";
import { translate } from "./translations";

/** "auto" follows the calendar. The others are for a look at any time. */
export const looks = ["auto", "hats", "retro", "off"] as const;
export type Look = (typeof looks)[number];
const read = (key: string) => localStorage.getItem(key) ?? "";
export const look = signal<Look>(
  looks.find((l) => l === read("look")) ?? "auto",
);
export const snowing = signal(read("snow") !== "off");
/** What is on now: "hats", "retro" or nothing. */
export const now = computed(() => {
  const wanted = look();
  return wanted === "auto" ? season() : wanted === "off" ? "" : wanted;
});
const dress = () =>
  document.documentElement.classList.toggle("retro", now() === "retro");
export function setLook(value: Look) {
  look.set(value);
  localStorage.setItem("look", value);
  dress();
}
export function setSnow(on: boolean) {
  snowing.set(on);
  localStorage.setItem("snow", on ? "on" : "off");
}
dress();

/** Snow, unless the system asks for less motion. Nothing here can be clicked. */
@Component({
  selector: "np-snow",
  template: `@if (now() === "hats" && snowing()) {
    <div class="snow" aria-hidden="true">
      @for (f of flakes; track $index) {
        <i
          [style.left.%]="f.x"
          [style.animation-duration.s]="f.time"
          [style.animation-delay.s]="-f.delay"
          [style.font-size.px]="f.size"
          >{{ f.shape }}</i
        >
      }
    </div>
  }`,
})
export class Snow {
  now = now;
  snowing = snowing;
  // Spread evenly, so a small number still looks like weather.
  flakes = Array.from({ length: 36 }, (_, i) => ({
    x: (i * 61.8) % 100,
    time: 11 + ((i * 7) % 12),
    delay: (i * 5.3) % 23,
    size: 8 + ((i * 3) % 11),
    shape: "❄❅•"[i % 3],
  }));
}

/** One stroke or area: its path, fill, outline and outline width. */
type Part = [d: string, fill?: string, line?: string, width?: number];
const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const bar = (x: number, y: number, w: number, h: number) =>
  `M${x} ${y}h${w}v${h}h${-w}z`;
/** Drawn by hand, 32 by 24, with the brim at the bottom. */
const drawings: Record<Shape, Part[]> = {
  santa: [
    [
      "M5 19C7 9 14 3 22 4c4 1 6 4 6 8l-3 1c-1-3-3-4-5-4 3 3 5 6 6 10z",
      "#c62f36",
    ],
    [bar(3, 18, 25, 5), "#fff", "#9fb0bb"],
    [dot(27, 14, 3), "#fff", "#9fb0bb"],
  ],
  beanie: [
    ["M5 19C5 9 10 5 16 5s11 4 11 14z", "#2b7a78"],
    ["M10 18c0-6 1-9 3-12M16 18V5M22 18c0-6-1-9-3-12", "none", "#a8e0d9", 1.5],
    [bar(4, 17, 24, 6), "#1d5654"],
    [dot(16, 4, 3), "#f0c75e"],
  ],
  top: [
    ["M9 3h14l-1 16H10z", "#2a3142"],
    [bar(9.5, 14, 13, 4), "#b3403a"],
    [bar(3, 18.5, 26, 4), "#2a3142"],
  ],
  party: [
    ["M16 2l9 21H7z", "#7a4fbf"],
    ["M12.500 11l8 2M10 17l13 3", "none", "#ffd45e", 2.5],
    [dot(16, 3, 2.5), "#ff7f6e"],
  ],
  wizard: [
    ["M19 1c-1 4 1 6 0 9l4 10H8z", "#2d3f8f"],
    [bar(2, 19, 28, 4), "#22306e"],
    [dot(15, 14, 1.8), "#ffd45e"],
    [dot(18.5, 8, 1.2), "#ffd45e"],
  ],
  chef: [
    [
      "M9 20v-6c-4 0-6-3-5-6s4-4 6-3c1-3 4-4 6-4s5 1 6 4c2-1 5 0 6 3s-1 6-5 6v6z",
      "#fff",
      "#8a9aa6",
    ],
    ["M9 18h14", "none", "#8a9aa6"],
  ],
  crown: [
    ["M4 21L3 7l7 6 6-10 6 10 7-6-1 14z", "#e2ac2b", "#a97a10"],
    [dot(16, 16.5, 2), "#c62f36"],
    [dot(9, 17.5, 1.5), "#2b7a78"],
    [dot(23, 17.5, 1.5), "#2b7a78"],
  ],
  cowboy: [
    ["M10 17c0-8 1-12 3-12 1 0 2 1 3 1s2-1 3-1c2 0 3 4 3 12z", "#96622f"],
    ["M1 14c4 3 8 4 15 4s11-1 15-4c-1 6-7 9-15 9S2 20 1 14z", "#7a4d21"],
    ["M10 15.500c4 1 8 1 12 0", "none", "#e8c48f", 1.5],
  ],
  hardhat: [
    ["M5 18C5 9 10 5 16 5s11 4 11 13z", "#f2b51d"],
    [bar(14, 4, 4, 14), "#d1960a"],
    [bar(2, 17.5, 28, 4), "#d1960a"],
  ],
  propeller: [
    ["M6 21C6 13 10 9 16 9V21z", "#c62f36"],
    ["M26 21c0-8-4-12-10-12V21z", "#2f62c0"],
    ["M12 21c0-7 2-11 4-12 2 1 4 5 4 12z", "#f2b51d"],
    ["M16 9V5", "none", "#667", 1.5],
    ["M16 5C12 2 7 2 6 4s5 3 10 1zM16 5c4-3 9-3 10-1s-5 3-10 1z", "#2b7a78"],
    [bar(5, 20, 22, 3), "#2f62c0"],
  ],
  beret: [
    ["M17 5l1-3", "none", "#8a2432", 2],
    ["M2 14c0-6 7-9 15-9s14 4 13 9c-1 4-6 4-9 4H9c-4 0-7-1-7-4z", "#a83042"],
    [bar(8, 17, 16, 4), "#7a1c2a"],
  ],
  jester: [
    ["M16 20V8C12 4 6 4 3 10c3-1 5 1 5 4l1 6z", "#7a4fbf"],
    ["M16 20V8c4-4 10-4 13 2-3-1-5 1-5 4l-1 6z", "#2b7a78"],
    [dot(3, 11, 2.5), "#f2b51d"],
    [dot(29, 11, 2.5), "#f2b51d"],
    [bar(7, 19, 18, 4), "#f2b51d"],
  ],
  graduate: [
    ["M8 12v7c4 3 12 3 16 0v-7z", "#2a3850"],
    ["M16 3l15 7-15 7L1 10z", "#44577a"],
    ["M16 10l11 3v6", "none", "#f2b51d", 1.5],
    [dot(27, 20, 2), "#f2b51d"],
  ],
  halo: [
    ["M3 14a13 5 0 1 0 26 0a13 5 0 1 0 -26 0z", "none", "#b98a00", 4.5],
    ["M3 14a13 5 0 1 0 26 0a13 5 0 1 0 -26 0z", "none", "#ffe27a", 2.5],
  ],
};
/** A hat. With a name it is read out, without one it is decoration. */
@Component({
  selector: "np-hat",
  template: `<svg
    viewBox="0 0 32 24"
    [class.lost]="lost()"
    [attr.role]="name() ? 'img' : null"
    [attr.aria-label]="name() ? t('Hat') + ': ' + t(name()) : null"
    [attr.aria-hidden]="name() ? null : true"
  >
    @for (p of parts(); track $index) {
      <svg:path
        [attr.d]="p[0]"
        [attr.fill]="p[1]"
        [attr.stroke]="p[2]"
        [attr.stroke-width]="p[3]"
      />
    }
  </svg>`,
})
export class HatPicture {
  shape = input.required<Shape>();
  name = input("");
  /** Not earned yet, so only its outline shows. */
  lost = input(false);
  lang = input("en");
  t = (key: string) => translate(key, this.lang());
  parts = computed(() => drawings[this.shape()]);
}
