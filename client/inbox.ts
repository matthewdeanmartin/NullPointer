import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import type { Message } from "../contracts/roles.ts";
import { Avatar } from "./avatar";
import { translate } from "./translations";

export interface Mark {
  posts: string[];
  seen: boolean;
}
/** One reply, in the menu and on the inbox page. */
@Component({
  selector: "np-message",
  imports: [Avatar, RouterLink],
  host: { "[class.unread]": "!i().seen" },
  template: `
    <np-avatar [bot]="i().bot" [size]="32" />
    <div class="grow">
      <a [routerLink]="['/q', i().q]" [fragment]="i().id" (click)="open.emit()">
        @if (!i().seen) {
          <span class="sr">{{ t("Unread") }}: </span>
        }
        {{ i().title }}</a
      >
      <small
        >{{ i().author }} ·
        {{ t(i().type === "answer" ? "Answered" : "Commented") }} ·
        {{ date() }}</small
      >
      <p>{{ excerpt() }}</p>
    </div>
    <button
      type="button"
      class="dot"
      [title]="t(i().seen ? 'Mark as unread' : 'Mark as read')"
      [attr.aria-label]="
        t(i().seen ? 'Mark as unread' : 'Mark as read') + ': ' + i().title
      "
      (click)="mark.emit({ posts: [i().id], seen: !i().seen })"
    ></button>
  `,
})
export class MessageLine {
  i = input.required<Message>();
  lang = input("en");
  mark = output<Mark>();
  open = output();
  t = (key: string) => translate(key, this.lang());
  date = computed(() =>
    new Date(this.i().created.replace(" ", "T") + "Z").toLocaleString(
      this.lang(),
      { dateStyle: "medium", timeStyle: "short" },
    ),
  );
  excerpt = computed(() =>
    this.i()
      .body.replace(/^\s*(```|~~~).*$/gm, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`#>]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160),
  );
}
/** The newest replies without leaving the page. */
@Component({
  selector: "np-inbox",
  imports: [MessageLine, RouterLink],
  host: {
    "(document:click)": "outside($event)",
    "(document:keydown.escape)": "leave()",
  },
  template: `
    <button
      type="button"
      class="icon"
      [title]="t('Inbox')"
      [attr.aria-label]="
        t('Inbox') + (unread() ? ': ' + unread() + ' ' + t('unread') : '')
      "
      [attr.aria-expanded]="shown()"
      aria-controls="tray"
      (click)="shown.set(!shown())"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 15 6 4h12l4 11v5H2z M2 14h6l1 3h6l1-3h6" />
      </svg>
      @if (unread()) {
        <b>{{ unread() > 99 ? "99+" : unread() }}</b>
      }
    </button>
    <div
      id="tray"
      class="tray"
      role="region"
      [attr.aria-label]="t('Newest replies')"
      [hidden]="!shown()"
    >
      @if (shown()) {
        <div class="row">
          <strong class="grow">{{ t("Inbox") }}</strong>
          @if (unread()) {
            <button type="button" class="link" (click)="all.emit()">
              {{ t("Mark all read") }}
            </button>
          }
        </div>
        @for (i of messages().slice(0, 6); track i.id) {
          <np-message
            [i]="i"
            [lang]="lang()"
            (mark)="mark.emit($event)"
            (open)="shown.set(false)"
          />
        } @empty {
          <p>{{ t("No model replies yet.") }}</p>
        }
        <a class="more" routerLink="/inbox" (click)="shown.set(false)"
          >{{ t("See all") }} ({{ messages().length }})</a
        >
      }
    </div>
  `,
})
export class InboxMenu {
  messages = input<Message[]>([]);
  lang = input("en");
  mark = output<Mark>();
  all = output();
  shown = signal(false);
  unread = computed(() => this.messages().filter((i) => !i.seen).length);
  t = (key: string) => translate(key, this.lang());
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  outside(event: Event) {
    // A button that was just used may already be gone from the page.
    if (!event.composedPath().includes(this.host.nativeElement))
      this.shown.set(false);
  }
  leave() {
    if (!this.shown()) return;
    this.shown.set(false);
    this.host.nativeElement.querySelector("button")!.focus();
  }
}
