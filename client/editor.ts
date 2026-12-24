import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  forwardRef,
  inject,
  input,
  signal,
  viewChild,
} from "@angular/core";
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from "@angular/forms";
import { upload } from "./api";
import { format, type Change, type Format } from "./format";
import { Snippets } from "./snippets";
import { translate } from "./translations";

@Component({
  selector: "np-editor",
  imports: [Snippets],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Editor),
      multi: true,
    },
  ],
  template: `
    <strong>{{ label() }}</strong>
    <div class="tools" role="group" [attr.aria-label]="t('Formatting')">
      @for (b of buttons; track b[0]) {
        <button
          type="button"
          [title]="b[2] ? 'Ctrl+' + b[2] : ''"
          [class]="'tool-' + b[0]"
          (click)="apply(b[0])"
        >
          {{ t(b[1]) }}
        </button>
      }
      <button type="button" (click)="picker.click()" [disabled]="busy()">
        {{ t(busy() ? "Adding…" : "Image") }}
      </button>
      <input
        #picker
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        (change)="picked($event)"
      />
      <div class="grow"></div>
      <button
        type="button"
        [attr.aria-pressed]="previewing()"
        (click)="togglePreview()"
      >
        {{ t("Live preview") }}
      </button>
    </div>
    <textarea
      #area
      [rows]="rows()"
      [attr.aria-label]="label()"
      [placeholder]="placeholder()"
      maxlength="80000"
      [value]="value"
      (input)="changed(area.value)"
      (blur)="touched()"
      (keydown)="shortcut($event)"
      (paste)="paste($event)"
    ></textarea>
    @if (error()) {
      <p class="warning" role="alert">{{ t(error()) }}</p>
    }
    @if (hasImages()) {
      <small>{{
        t(
          "Images stay on this computer. Models only get the description in brackets, so write down what matters."
        )
      }}</small>
    }
    @if (previewing() && value.trim()) {
      <div
        class="preview"
        role="region"
        [attr.aria-label]="t('Preview')"
        [npText]="value"
        [npLang]="lang()"
      ></div>
    }
  `,
})
export class Editor implements ControlValueAccessor {
  label = input.required<string>();
  placeholder = input("");
  rows = input(5);
  lang = input("en");
  t = (key: string) => translate(key, this.lang());
  value = "";
  busy = signal(false);
  error = signal("");
  previewing = signal(localStorage.getItem("preview") !== "off");
  area = viewChild.required<ElementRef<HTMLTextAreaElement>>("area");
  cd = inject(ChangeDetectorRef);
  buttons: [Format, string, string?][] = [
    ["bold", "Bold", "B"],
    ["italic", "Italic", "I"],
    ["code", "Code", "E"],
    ["block", "Code block"],
    ["link", "Link", "K"],
    ["quote", "Quote"],
    ["bullets", "Bullets"],
    ["numbers", "Numbers"],
    ["heading", "Heading"],
  ];
  changed: (value: string) => void = () => {};
  touched = () => {};
  registerOnChange(fn: (value: string) => void) {
    this.changed = (value) => {
      this.value = value;
      fn(value);
    };
  }
  registerOnTouched(fn: () => void) {
    this.touched = fn;
  }
  writeValue(value: string | null) {
    this.value = value ?? "";
    this.cd.markForCheck();
  }
  hasImages() {
    return this.value.includes("](/images/");
  }
  togglePreview() {
    this.previewing.update((on) => !on);
    localStorage.setItem("preview", this.previewing() ? "on" : "off");
  }
  private replace(c: Change) {
    const el = this.area().nativeElement;
    el.focus();
    el.setSelectionRange(c.from, c.to);
    // Deprecated, but the only way to keep the browser's own undo history.
    // eslint-disable-next-line @typescript-eslint/no-deprecated, @typescript-eslint/no-unnecessary-condition
    if (!document.execCommand?.("insertText", false, c.insert)) {
      el.setRangeText(c.insert);
      this.changed(el.value);
    }
    el.setSelectionRange(c.start, c.end);
  }
  apply(kind: Format) {
    const el = this.area().nativeElement;
    this.replace(format(kind, el.value, el.selectionStart, el.selectionEnd));
  }
  shortcut(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const hit = this.buttons.find((b) => b[2]?.toLowerCase() === e.key);
    if (!hit) return;
    e.preventDefault();
    this.apply(hit[0]);
  }
  paste(e: ClipboardEvent) {
    const image = [...(e.clipboardData?.files ?? [])].find((f) =>
      f.type.startsWith("image/"),
    );
    // Office apps copy text together with a picture of it. Keep the text.
    if (!image || e.clipboardData!.getData("text/plain")) return;
    e.preventDefault();
    void this.add(image);
  }
  picked(e: Event) {
    const box = e.target as HTMLInputElement;
    const image = box.files?.[0];
    box.value = "";
    if (image) void this.add(image);
  }
  private async add(image: Blob) {
    this.error.set("");
    this.busy.set(true);
    try {
      const url = await upload(await redraw(image));
      const el = this.area().nativeElement;
      const alt = this.t("describe this image");
      const start = el.selectionStart + 2;
      this.replace({
        from: el.selectionStart,
        to: el.selectionEnd,
        insert: `![${alt}](${url})`,
        start,
        end: start + alt.length,
      });
    } catch {
      this.error.set(
        "Could not add this image. Use a PNG, JPEG, WebP or GIF under 6 MB.",
      );
    } finally {
      this.busy.set(false);
      this.cd.markForCheck();
    }
  }
}
/** Drawing a copy drops hidden data such as the place a photo was taken. */
export async function redraw(image: Blob, limit = 2400): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = image.type === "image/jpeg" ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, type, 0.9),
  );
  if (!blob) throw Error("image");
  return blob;
}
