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

describe("0.5.0 regressions, second review, without a vault", () => {
  it("only takes source markers outside code blocks", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const quoted = ["```", MANAGED_START, "我手写的说明", MANAGED_END, "```"].join("\n");
    const note = `---\na: 1\n---\n\n${quoted}\n\n${MANAGED_START}\n旧正文\n${MANAGED_END}\n`;
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n新正文\n${MANAGED_END}`);
    expect(merged.content).toContain(quoted);
    if (merged.replaced) {
      expect(merged.content).toContain(`${quoted}\n\n${MANAGED_START}\n新正文\n${MANAGED_END}`);
      expect(merged.content).not.toContain("旧正文");
    }
  });

  it("skips a refresh when an unfenced second marker makes the region unclear", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const note = `我写了 \`${MANAGED_START}\` 和 ${MANAGED_END}\n\n${MANAGED_START}\n旧正文\n${MANAGED_END}\n`;
    expect(mergeManagedBlock(note, `${MANAGED_START}\n新\n${MANAGED_END}`).replaced).toBe(false);
  });

  const page = (title: string, description: string) => [
    `<html><head><title>${title}</title>`,
    `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${ID}">`,
    `<meta property="og:description" content="${description}">`,
    "</head><body></body></html>"
  ].join("");

  it("refuses a deleted-post notice page even when it names the post", () => {
    expect(() => parseXhsPage(page("该笔记已删除 - 小红书", "作者已删除这篇笔记"), { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` }))
      .toThrow("已删除");
    expect(() => parseXhsPage(page("小红书", "该内容已被删除"), { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` }))
      .toThrow("已删除");
  });

  it("imports a valid post whose title talks about a missing page", () => {
    const parsed = parseXhsPage(page("网页显示页面不存在时怎么办 - 小红书", "三个排查步骤"), { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });
    expect(parsed.sourceId).toBe(ID);
  });
});

describe("window language, second review", () => {
  it("labels links and explains preview failures in the window's language", async () => {
    const { Strings } = await import("../src/ui/i18n");
    const en = new Strings("en");
    const ja = new Strings("ja");
    const zh = new Strings("zh");
    const slip = classifyShareInput(`https://www.xiaohongshu.com/explore/${ID}`).slips[0]!;
    expect(zh.slipLabel(slip)).toBe("笔记 67abc1…5678");
    expect(en.slipLabel(slip)).not.toMatch(/\p{Script=Han}/u);
    expect(ja.slipLabel(slip)).toContain("67abc1…5678");
    const reason = "公开页面请求失败（HTTP 403）。";
    const recovery = "稍后重试；插件不会尝试绕过平台限制。";
    expect(en.diagnostic(reason)).toContain("403");
    expect(en.diagnostic(reason)).not.toMatch(/\p{Script=Han}/u);
    expect(en.diagnostic(recovery)).not.toMatch(/\p{Script=Han}/u);
    expect(ja.diagnostic(recovery)).not.toBe(recovery);
    expect(zh.diagnostic(reason)).toBe(reason);
  });

  it("names the commands in English in the English README, and keeps patch fixes out of 0.5.0", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    const english = readme.slice(0, readme.indexOf("\n## ", readme.indexOf("## Install") + 1));
    // 0.5.0 shows the Chinese names; from the next version they follow the window language. Both are named.
    const quickStart = english.split("\n").find((line) => line.startsWith("Nothing opens on its own")) ?? "";
    expect(quickStart).toContain("使用说明");
    expect(quickStart).toContain("Open the quick start guide");
    expect(quickStart).toContain("0.5.0");
    const v050 = readme.slice(readme.indexOf("**0.5.0**"), readme.indexOf("**0.4.1**"));
    expect(v050).not.toContain("keeps their ISO dates");
    expect(v050).not.toContain("leaves a `source_title`");
  });
});

describe("0.5.0 regressions, third review, without a vault", () => {
  const body = (text: string) => `> [!ei-source] 作者\n\n## 原始内容\n\n${text}`;

  it("never writes into a fence opened in a list item", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const quote = ["```", MANAGED_START, "我手写的说明", MANAGED_END, "```"].join("\n");
    const note = [
      "---", "a: 1", "---", "",
      "- ```", "  print(1)", "  ```", "",
      MANAGED_START, body("旧正文"), MANAGED_END, "",
      "<!-- evidence-inbox:user:start -->", "## 我的笔记", "", quote, "<!-- evidence-inbox:user:end -->", ""
    ].join("\n");
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n${body("新正文")}\n${MANAGED_END}`);
    expect(merged.content).toContain(quote);
    if (merged.replaced) {
      expect(merged.content).not.toContain("旧正文");
      expect(merged.content.indexOf("新正文")).toBeLessThan(merged.content.indexOf("## 我的笔记"));
    }
  });

  it("refreshes a note that quotes the markers in a fence inside a callout", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const callout = ["> [!note] 引用", "> ```", `> ${MANAGED_START}`, `> ${MANAGED_END}`, "> ```"].join("\n");
    const note = [MANAGED_START, body("旧正文"), MANAGED_END, "", callout, ""].join("\n");
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n${body("新正文")}\n${MANAGED_END}`);
    expect(merged.replaced).toBe(true);
    expect(merged.content).toContain(callout);
    expect(merged.content).toContain("新正文");
  });

  it("skips when a quoted pair is not inside any fence", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const note = [MANAGED_START, "我手写的说明", MANAGED_END, "", MANAGED_START, body("旧正文"), MANAGED_END, ""].join("\n");
    expect(mergeManagedBlock(note, `${MANAGED_START}\n${body("新")}\n${MANAGED_END}`).replaced).toBe(false);
  });

  it("imports a picture post whose summary is just 404", () => {
    const html = [
      "<html><head><title>404 乐队现场 - 小红书</title>",
      `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${ID}">`,
      '<meta property="og:description" content="404">',
      '<meta name="author" content="乐迷">',
      '<meta property="og:image" content="https://sns-webpic-qc.xhscdn.com/band.jpg">',
      "</head><body></body></html>"
    ].join("");
    const parsed = parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });
    expect(parsed.images).toHaveLength(1);
  });

  it("puts the platform's error code back in English and Japanese", async () => {
    const { Strings } = await import("../src/ui/i18n");
    const text = "小红书没有放行这次匿名访问，转到了登录或验证页（代码 300012）。插件不登录，也不绕过验证。";
    expect(new Strings("en").diagnostic(text)).toContain("300012");
    expect(new Strings("ja").diagnostic(text)).toContain("300012");
    expect(new Strings("en").diagnostic("检测到循环重定向，已停止请求。")).not.toMatch(/\p{Script=Han}/u);
  });

  it("offers AI only for the real posts that will be imported", async () => {
    const { aiTargets } = await import("../src/import/import-service");
    const sample = { kind: "success", source: { sample: true } };
    const real = { kind: "success", source: {} };
    const items = [sample, real] as unknown as Parameters<typeof aiTargets>[0];
    expect(aiTargets(items, new Set([0, 1]))).toEqual({ real: 1, sample: 1 });
    expect(aiTargets(items, new Set([0]))).toEqual({ real: 0, sample: 1 });
  });
});
