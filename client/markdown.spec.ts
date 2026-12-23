import { describe, it, expect } from "vitest";
import { markdown } from "./markdown";
describe("text only rendering", () => {
  it("blocks active content and media", () => {
    const html = markdown(
      "<script>alert(1)</script> ![img](https://example.com/img) [bad](javascript:alert(1))",
    );
    expect(html).not.toMatch(/<img|<script|href="javascript:/);
  });
  it("supports unicode and code", () =>
    expect(markdown("**豆腐**\n\n~~~\n<b>\n~~~")).toContain("&lt;b&gt;"));
});
