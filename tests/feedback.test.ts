import { describe, expect, it } from "vitest";
import { feedbackUrl, platformName } from "../src/core/feedback";

describe("feedback link", () => {
  it("opens the issue form with only the three versions filled in", () => {
    const url = new URL(feedbackUrl("Rexxall/obsidian-evidence-inbox", "bug", { pluginVersion: "0.4.0", obsidianVersion: "1.13.2", os: "macOS" }));
    expect(url.origin + url.pathname).toBe("https://github.com/Rexxall/obsidian-evidence-inbox/issues/new");
    expect(Object.fromEntries(url.searchParams)).toEqual({ template: "2-bug.yml", "plugin-version": "0.4.0", "obsidian-version": "1.13.2", os: "macOS" });
    expect(new URL(feedbackUrl("a/b", "feature", { pluginVersion: "1", obsidianVersion: "1", os: "" })).searchParams.get("template")).toBe("3-feature.yml");
  });

  it("names the mobile app before the desktop system", () => {
    expect(platformName({ isMacOS: true, isIosApp: true })).toBe("iOS");
    expect(platformName({ isWin: true })).toBe("Windows");
    expect(platformName({})).toBe("");
  });
});
