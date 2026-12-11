import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { safeSourceText, renderManagedBlock } from "../src/core/markdown";
import { parseXhsPage } from "../src/core/xhs-parser";
import { safeFilename, stableNoteFilename } from "../src/core/paths";
import { classifyShareInput } from "../src/core/urls";
import { normalizeSettings } from "../src/settings";
import { EvidenceImportModal } from "../src/ui/import-modal";
import { EvidenceInboxOnboardingModal } from "../src/ui/onboarding-modal";
import type EvidenceInboxPlugin from "../src/main";
import type { WriteNoteInput } from "../src/types";

const ID = "67abc1230000000012345678";

describe("0.5.0 regressions without a vault", () => {
  it("keeps the indentation of post text", () => {
    expect(safeSourceText("if ready:\n    run()\n\tdone()")).toBe("if ready:\n    run()\n\tdone()");
  });

  it("imports a valid post whose title mentions deleted photos", () => {
    const html = [
      "<html><head><title>如何恢复已删除的照片 - 小红书</title>",
      `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${ID}">`,
      '<meta property="og:description" content="三步找回手机里删掉的照片">',
      "</head><body></body></html>"
    ].join("");
    const parsed = parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });
    expect(parsed.sourceId).toBe(ID);
    expect(parsed.body).toContain("三步找回");
  });

  it("still reports a deleted post's error page as deleted", () => {
    const html = "<html><head><title>笔记已删除 - 小红书</title></head><body></body></html>";
    expect(() => parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` })).toThrow("已删除");
  });

  it("never names a note after a Windows device", () => {
    for (const title of ["CON", "nul", "Com1", "LPT9", "aux.txt", "PRN "]) {
      const stem = stableNoteFilename(title, ID).slice(0, -3);
      expect(stem.split(".")[0]!.trim()).not.toMatch(/^(con|prn|aux|nul|com\d|lpt\d)$/i);
    }
    expect(safeFilename("Console")).toBe("Console");
  });

  it("does not claim the page had no pictures when none could be read", () => {
    const input = {
      source: {
        platform: "xiaohongshu", sourceId: ID, canonicalUrl: `https://www.xiaohongshu.com/explore/${ID}`, title: "t", author: "a",
        body: "正文", tags: [], images: [], capturedAt: "2026-12-10T00:00:00.000Z", warnings: ["未提取到公开图片。"],
        sourceKind: "unknown", extractionMethod: "initial_state"
      },
      template: "raw", captureState: "complete", mediaState: "skipped", aiState: "not_requested"
    } as unknown as WriteNoteInput;
    expect(renderManagedBlock(input)).not.toContain("公开页面没有图片");
  });

  it("does not promise to read once a repeat of a link left out of the batch", () => {
    const links = Array.from({ length: 11 }, (_, n) => `https://www.xiaohongshu.com/explore/67abc12300000000000000${String(n).padStart(2, "0")}`);
    const { slips, ready } = classifyShareInput([...links, links[10]].join("\n"), 10);
    expect(ready).toBe(10);
    expect(slips[11]?.kind).toBe("over-limit");
    expect(slips[11]?.reason).not.toContain("只读一次");
  });

  it("keeps the pasted draft through the quick start and back", () => {
    const calls: unknown[][] = [];
    const owner = {
      settings: normalizeSettings({}),
      openOnboarding: (draft?: string) => calls.push(["guide", draft]),
      openImportModal: (text?: string, sample?: boolean) => calls.push(["import", text, sample]),
      releaseImportModal: () => undefined,
      saveSettings: async () => { calls.push(["save"]); }
    } as unknown as EvidenceInboxPlugin;
    const app = {} as App;
    new EvidenceImportModal(app, owner, "https://xhslink.com/a/AbCdEf123").openGuide();
    expect(calls).toEqual([["guide", "https://xhslink.com/a/AbCdEf123"]]);
    const guide = new EvidenceInboxOnboardingModal(app, owner, "https://xhslink.com/a/AbCdEf123");
    guide.startImport();
    guide.startImport(true);
    expect(calls.slice(1)).toEqual([
      ["import", "https://xhslink.com/a/AbCdEf123", false],
      ["import", "https://xhslink.com/a/AbCdEf123", true]
    ]);
  });

  it("no longer keeps a quick-start flag nothing reads", () => {
    expect(normalizeSettings({ hasSeenOnboarding: true })).not.toHaveProperty("hasSeenOnboarding");
  });

  it("names only released versions in the bundled guide", () => {
    expect(readFileSync(new URL("../skills/evidence-inbox/SKILL.md", import.meta.url), "utf8")).not.toContain("0.4.2");
  });
});

describe("0.4.1 notes keep their heading", () => {
  it("keeps the old title heading on refresh, so links to it still land", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const old = `---\na: 1\n---\n\n${MANAGED_START}\n# 周记\n\n> [!info] 来源\n旧正文\n${MANAGED_END}\n`;
    const merged = mergeManagedBlock(old, `${MANAGED_START}\n> [!ei-source] 作者\n新正文\n${MANAGED_END}`);
    expect(merged.replaced).toBe(true);
    expect(merged.content).toContain(`${MANAGED_START}\n# 周记\n\n> [!ei-source] 作者`);
    expect(merged.content).toContain("新正文");
  });
});
