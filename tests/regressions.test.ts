import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Setting, type App } from "obsidian";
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
  it("skips the refresh when a code block before the region quotes a pair", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const quoted = ["```", MANAGED_START, "我手写的说明", MANAGED_END, "```"].join("\n");
    const note = `---\na: 1\n---\n\n${quoted}\n\n${MANAGED_START}\n旧正文\n${MANAGED_END}\n`;
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n新正文\n${MANAGED_END}`);
    // As in 0.5.0: more than one pair in the note, so the refresh is skipped and nothing is written.
    expect(merged.replaced).toBe(false);
    expect(merged.content).toBe(note);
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
    // 0.5.0 shows the Chinese names; from 0.6.0 they follow the window language. Both are named.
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
    expect(merged.replaced).toBe(false);
    expect(merged.content).toBe(note);
  });

  it("skips, and keeps the note as it is, when a callout quotes the markers (0.5.0 behaviour)", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const callout = ["> [!note] 引用", "> ```", `> ${MANAGED_START}`, `> ${MANAGED_END}`, "> ```"].join("\n");
    const note = [MANAGED_START, body("旧正文"), MANAGED_END, "", callout, ""].join("\n");
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n${body("新正文")}\n${MANAGED_END}`);
    expect(merged.replaced).toBe(false);
    expect(merged.content).toBe(note);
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

describe("0.5.0 regressions, fourth review, without a vault", () => {
  const body = (text: string) => `> [!ei-source] 作者\n\n## 原始内容\n\n${text}`;

  it("never writes into the user's code block when a closed block above shows fence syntax (path A)", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const quote = ["```", MANAGED_START, "## 原始内容", "我手写的旧版摘录和说明", MANAGED_END, "```"].join("\n");
    const note = ["```markdown", "- ```", "```", "", MANAGED_START, body("旧正文"), MANAGED_END, "", "## 我的笔记", "", quote, ""].join("\n");
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n${body("新正文")}\n${MANAGED_END}`);
    expect(merged.replaced).toBe(false);
    expect(merged.content).toBe(note);
  });

  it("never removes writing between the region and my notes when the post has a list tilde line (path B)", async () => {
    const { mergeManagedBlock, safeSourceText, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const note = [
      MANAGED_START, body(safeSourceText("- ~~~重点分隔~~~")), MANAGED_END, "",
      "我自己的摘要", "", "~~~", MANAGED_END, "~~~", ""
    ].join("\n");
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n${body("新正文")}\n${MANAGED_END}`);
    expect(merged.replaced).toBe(false);
    expect(merged.content).toBe(note);
  });

  it("refreshes a note saved with Windows line endings", async () => {
    const { mergeManagedBlock, MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    const note = [MANAGED_START, body("旧正文"), MANAGED_END, "", "## 我的笔记", ""].join("\r\n");
    const merged = mergeManagedBlock(note, `${MANAGED_START}\n${body("新正文")}\n${MANAGED_END}`);
    expect(merged.replaced).toBe(true);
    expect(merged.content).toContain("新正文");
    expect(merged.content).not.toContain("旧正文");
  });

  const skeletonPage = (detail: string) => [
    "<html><head><title>该笔记已删除 - 小红书</title>",
    `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${ID}">`,
    '<meta property="og:description" content="作者已删除这篇笔记">',
    `</head><body><script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${ID}":${detail}}}};</script></body></html>`
  ].join("");

  for (const detail of [
    `{"note":{"noteId":"${ID}","title":"","desc":"","imageList":[],"user":{"userId":"","nickname":""}}}`,
    `{"note":{"noteId":"${ID}"}}`,
    `{"note":{"id":"${ID}"}}`,
    '{"note":{"type":"normal"}}',
    '{"note":{"user":{"nickname":""}}}',
    '{"note":{"desc":"   "}}',
    '{"note":{"imageList":[{}]}}',
    '{"note":{"title":"该笔记已删除","desc":"作者已删除这篇笔记"}}'
  ]) {
    it(`does not take a skeleton detail for post data: ${detail.slice(0, 40)}`, () => {
      let parsed: ReturnType<typeof parseXhsPage> | null = null;
      try {
        parsed = parseXhsPage(skeletonPage(detail), { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });
      } catch {
        parsed = null;
      }
      expect(parsed?.extractionMethod ?? "refused").not.toBe("initial_state");
    });
  }

  it("imports a first post whose title only starts like a sign-in notice", () => {
    const html = [
      "<html><head><title>请登录官网下载最新版 - 小红书</title>",
      `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${ID}">`,
      '<meta property="og:description" content="三步装好">',
      "</head><body></body></html>"
    ].join("");
    expect(parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` }).sourceId).toBe(ID);
  });

  it("has no stray bracket when the platform gives no error code, and translates the results window", async () => {
    const { Strings } = await import("../src/ui/i18n");
    const en = new Strings("en");
    expect(en.diagnostic("小红书没有放行这次匿名访问，转到了登录或验证页。插件不登录，也不绕过验证。")).not.toContain(")");
    const han = /\p{Script=Han}/u;
    for (const text of [
      "公开页面请求失败（HTTP 403）。 稍后重试；插件不会尝试绕过平台限制。",
      "检测到循环重定向，已停止请求。 打开原链接确认公开可见；若仍失败，请保留错误说明用于兼容性修复。",
      "无法预览的链接",
      "本批已有相同来源，已跳过重复项。",
      "已有同源笔记，但来源区标记缺失、位置不对，或笔记里另有引用的标记；为保护你的内容已跳过更新。",
      "未提取到正文，请打开原链接核对。",
      "未提取到公开图片。"
    ]) expect(en.diagnostic(text), text).not.toMatch(han);
  });
});

describe("0.5.0 regressions, fifth review", () => {
  const statePage = (note: Record<string, unknown>, title = "") => [
    `<html><head><title>${title}</title></head><body>`,
    `<script>window.__INITIAL_STATE__=${JSON.stringify({ note: { noteDetailMap: { [ID]: { note: { id: ID, ...note } } } } })};</script>`,
    "</body></html>"
  ].join("");
  const images = [1, 2, 3].map((n) => ({ urlDefault: `https://sns-webpic-qc.xhscdn.com/202412071234/0a1b2c3d4e5f60718293a4b5c6d7e8f9/1040g2sg31b8kq7r${n}abc0g5p9dl0d4!nd_dft_wlteh_webp_3` }));
  const parse = (html: string) => parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });

  it("keeps every picture, the author and the time of a post with pictures and no words", () => {
    const parsed = parse(statePage({ title: "", desc: "", imageList: images, user: { nickname: "摄影的人" }, time: 1764979200000, type: "normal" }));
    expect(parsed.extractionMethod).toBe("initial_state");
    expect(parsed.images).toHaveLength(3);
    expect(parsed.author).toBe("摄影的人");
    expect(parsed.publishedAt).toBeTruthy();
  });

  it("keeps a video post with no words", () => {
    const parsed = parse(statePage({ title: "", desc: "", type: "video", video: { consumer: { originVideoKey: "pre_post/1040g2t031b8kq7r" }, media: { stream: { h264: [{ masterUrl: "https://sns-video-qc.xhscdn.com/stream/110/258/01e7a1b2c3d4e5f6_258.mp4" }] } } }, user: { nickname: "拍视频的人" } }));
    expect(parsed.extractionMethod).toBe("initial_state");
    expect(parsed.sourceKind).toBe("video");
  });

  it("imports a picture post titled 404 or 登录", () => {
    for (const title of ["404", "登录", "Verify"]) {
      const parsed = parse(statePage({ title, desc: "", imageList: images, user: { nickname: "乐迷" } }, `${title} - 小红书`));
      expect(parsed.extractionMethod).toBe("initial_state");
      expect(parsed.images).toHaveLength(3);
    }
  });

  it("joins result warnings without doubled stops", async () => {
    const { Strings } = await import("../src/ui/i18n");
    const warnings = ["未提取到正文，请打开原链接核对。", "未提取到公开图片。"];
    expect(new Strings("ja").joinWarnings(warnings)).not.toContain("。。");
    expect(new Strings("en").joinWarnings(warnings)).not.toContain(".;");
  });

  it("names quoted markers in the preview conflict note and counts skipped summaries apart", async () => {
    const { Strings } = await import("../src/ui/i18n");
    expect(new Strings("zh").t("conflictNote")).toContain("另有引用的标记");
    expect(new Strings("en").t("conflictNote")).toContain("quoted");
    expect(new Strings("en").summary(1, 0, 0, 2).join("")).toContain("2 will skip");
  });
});

describe("0.5.0 regressions, sixth review, without a vault", () => {
  const page = (note: Record<string, unknown>, head: string, body = "") => [
    `<html><head>${head}<meta property="og:url" content="https://www.xiaohongshu.com/explore/${ID}"></head><body>${body}`,
    `<script>window.__INITIAL_STATE__=${JSON.stringify({ note: { noteDetailMap: { [ID]: { note } } } })};</script>`,
    "</body></html>"
  ].join("");
  const parse = (html: string) => {
    try {
      return parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });
    } catch {
      return null;
    }
  };

  it("does not take a video object of placeholder strings for a video", () => {
    for (const video of [
      { media: { video: { bizId: "0", codec: "h264" }, stream: { h264: [] } } },
      { videoId: "0" },
      { status: "deleted" },
      { error: "need_login" },
      { consumer: { originVideoKey: "pre_post/abc" } }
    ]) {
      const parsed = parse(page({ noteId: ID, title: "", desc: "", type: "video", video }, "<title>小红书</title>"));
      expect(parsed?.extractionMethod ?? "refused", JSON.stringify(video)).not.toBe("initial_state");
    }
  });

  it("does not let a placeholder picture overrule a deleted or sign-in notice", () => {
    for (const [head, note, body] of [
      ["<title>该笔记已删除 - 小红书</title>", { noteId: ID, title: "该笔记已删除", desc: "作者已删除这篇笔记", imageList: [{ urlDefault: "https://fe-static.xhscdn.com/deleted.png" }] }, ""],
      ["<title>请登录后继续浏览 - 小红书</title><meta property=\"og:description\" content=\"登录后即可查看完整笔记\">", { noteId: ID, imageList: [{ urlDefault: "https://sns-webpic-qc.xhscdn.com/default-cover.jpg" }] }, ""],
      ["<title>安全验证 - 小红书</title>", { noteId: ID, imageList: [{ urlDefault: "https://www.xiaohongshu.com/website-login/captcha" }] }, '<div class="captcha"></div>']
    ] as const) {
      const parsed = parse(page(note, head, body));
      expect(parsed?.extractionMethod ?? "refused", head).not.toBe("initial_state");
    }
  });
});

describe("0.5.0 regressions, seventh review", () => {
  const page = (note: Record<string, unknown>, body = "") => [
    `<html><head><title>小红书</title></head><body>${body}`,
    `<script>window.__INITIAL_STATE__=${JSON.stringify({ note: { noteDetailMap: { [ID]: { note: { id: ID, title: "", desc: "", user: { nickname: "作者" }, ...note } } } } })};</script>`,
    "</body></html>"
  ].join("");
  const parse = (html: string) => parseXhsPage(html, { requestedUrl: `https://www.xiaohongshu.com/explore/${ID}` });

  it("does not take 404 inside a CDN timestamp for a placeholder", () => {
    const url = "https://sns-webpic-qc.xhscdn.com/20241207140405/0a1b2c3d4e5f60718293a4b5c6d7e8f9/1040g2sg31b8kq7rabc0g5p9dl0d4!nd_dft_wlteh_webp_3";
    expect(parse(page({ imageList: [{ urlDefault: url }] })).extractionMethod).toBe("initial_state");
  });

  it("reads a video stream served over http from the media CDN", () => {
    const video = { media: { stream: { h264: [{ masterUrl: "http://sns-video-bd.xhscdn.com/stream/110/258/01e7a1b2c3d4e5f6_258.mp4" }] } } };
    expect(parse(page({ type: "video", video })).extractionMethod).toBe("initial_state");
  });

  it("is not put off by an icon class that mentions verify or captcha", () => {
    const url = "https://sns-webpic-qc.xhscdn.com/202412071234/0a1b2c3d4e5f60718293a4b5c6d7e8f9/1040g2sg31b8kq7rabc0g5p9dl0d4!nd_dft_wlteh_webp_3";
    expect(parse(page({ imageList: [{ urlDefault: url }] }, '<i class="verify-icon"></i><span id="captcha-hint-badge"></span>')).extractionMethod).toBe("initial_state");
  });

  it("is not put off by a captcha box inside a hidden parent, but is by one after it", () => {
    const url = "https://sns-webpic-qc.xhscdn.com/202412071234/0a1b2c3d4e5f60718293a4b5c6d7e8f9/1040g2sg31b8kq7rabc0g5p9dl0d4!nd_dft_wlteh_webp_3";
    const box = '<div><p></p></div><div class="captcha-container"></div>';
    const read = (body: string) => {
      try { return parse(page({ imageList: [{ urlDefault: url }] }, body)).extractionMethod; } catch { return "refused"; }
    };
    for (const parent of ["<div hidden>", '<div class="mask" hidden="">', '<div style="display: none">']) {
      expect(read(`${parent}${box}</div>`)).toBe("initial_state");
      expect(read(`${parent}</div>${box}`)).toBe("refused");
      expect(read(`${parent}${box}`)).toBe("refused");
    }
    // Only a real attribute hides what is inside.
    expect(read(`<div title="now hidden or not">${box}</div>`)).toBe("refused");
    expect(read(`<input hidden>${box}`)).toBe("refused");
  });

  it("still refuses a placeholder file and a whole error page", () => {
    const placeholder = "https://sns-webpic-qc.xhscdn.com/static/images/default-cover-placeholder.png";
    const refusedOrSummary = (html: string) => {
      try { return parse(html).extractionMethod; } catch { return "refused"; }
    };
    expect(refusedOrSummary(page({ imageList: [{ urlDefault: placeholder }] }))).not.toBe("initial_state");
    const real = "https://sns-webpic-qc.xhscdn.com/202412071234/0a1b2c3d4e5f60718293a4b5c6d7e8f9/1040g2sg31b8kq7rabc0g5p9dl0d4!nd_dft_wlteh_webp_3";
    expect(refusedOrSummary(page({ imageList: [{ urlDefault: real }] }, '<div class="error-page"></div>'))).not.toBe("initial_state");
    const withCode = page({ imageList: [{ urlDefault: real }] }).replace('{"note":{"noteDetailMap"', '{"errorCode":-510001,"note":{"noteDetailMap"');
    expect(refusedOrSummary(withCode)).not.toBe("initial_state");
  });
});

describe("page and guide regressions", () => {
  const requestedUrl = `https://www.xiaohongshu.com/explore/${ID}`;
  const parse = (note: Record<string, unknown>) => {
    const data = { note: { noteDetailMap: { [ID]: { note } } } };
    return parseXhsPage(`<meta property="og:description" content="摘要"><script>window.__INITIAL_STATE__=${JSON.stringify(data)};</script>`, { requestedUrl });
  };

  it.each(["404", "登录"])("accepts an Open Graph post titled %s with a real summary", (title) => {
    const html = `<title>${title} - 小红书</title><meta property="og:url" content="${requestedUrl}"><meta property="og:description" content="乐队的第一场演出">`;
    expect(parseXhsPage(html, { requestedUrl })).toMatchObject({ title, body: "乐队的第一场演出", bodyFromState: false });
  });

  it("uses nonblank alternate title and body fields before metadata", () => {
    expect(parse({ title: "  ", displayTitle: "标题", desc: "", content: "完整内容" }))
      .toMatchObject({ title: "标题", body: "完整内容", bodyFromState: true });
  });

  it("keeps first-line indentation through parsing and rendering", () => {
    const body = "    first()\n\tsecond()";
    expect.soft(parse({ desc: body }).body).toBe(body);
    expect(safeSourceText(body)).toBe(body);
  });

  it.each([
    ["zh", "返回", "稍后再说"],
    ["ja", "戻って直す", "あとで"],
    ["en", "Back", "Later"]
  ])("labels the guide dismissal Back only with a draft (%s)", (lang, back, later) => {
    vi.stubGlobal("__obsidianLanguage", lang);
    const labels: string[] = [];
    const button = {
      setButtonText(text: string) { labels.push(text); return this; },
      setCta() { return this; },
      onClick() { return this; }
    };
    Object.assign(Setting.prototype, {
      addButton(draw: (value: typeof button) => void) { draw(button); return this; }
    });
    try {
      const el = { empty() {}, createEl() { return this; }, setText() {}, addClass() {} };
      for (const [draft, label] of [["link", back], ["", later]]) {
        const modal = new EvidenceInboxOnboardingModal({} as App, {} as EvidenceInboxPlugin, draft);
        Object.assign(modal, { contentEl: el, modalEl: el, titleEl: el });
        labels.length = 0;
        modal.onOpen();
        expect(labels[0]).toBe(label);
      }
    } finally {
      Reflect.deleteProperty(Setting.prototype, "addButton");
      vi.unstubAllGlobals();
    }
  });

  it("returns the draft once on guide dismissal", () => {
    const calls: string[] = [];
    const owner = { openImportModal: (text: string) => calls.push(text) } as unknown as EvidenceInboxPlugin;
    const draft = "https://xhslink.com/a/AbCdEf123";
    const guide = (text = "") => {
      const modal = new EvidenceInboxOnboardingModal({} as App, owner, text);
      Object.assign(modal, { contentEl: { empty() {} }, close: () => modal.onClose() });
      return modal;
    };
    guide().close();
    expect(calls).toEqual([]);
    guide(draft).startImport(true);
    expect(calls).toEqual([draft]);
    guide(draft).close();
    expect(calls).toEqual([draft, draft]);
  });
});

describe("share tokens in post text", () => {
  const note = "https://www.xiaohongshu.com/explore/67abc1230000000012345678";
  it.each([
    [`${note}?xsec_token=DEMO%3D&xsec_source=pc`, note],
    [`看（${note}?xsec_token=DEMO）再说`, `看（${note}）再说`],
    [`[帖](${note}?xsec_token=DEMO)后面的字abc`, `[帖](${note})后面的字abc`],
    [`${note}?xsec_token=DEMO, then more`, `${note}, then more`],
    ["https://a.example/x?xsec_token=DEMO&web_session=DEMO&b=2#c", "https://a.example/x?b=2#c"],
    ["https://a.example/x?b=2&xsec_token=DEMO。完", "https://a.example/x?b=2。完"],
    ["https://a.example/x?b=2&amp;xsec_token=DEMO", "https://a.example/x?b=2"],
    ["https://a.example/?to=x%3Fxsec_token%3DDEMO%26s%3D1&p=2", "https://a.example/?to=x%3Fs%3D1&p=2"],
    ["https://a.example/?to=x%253Fxsec_token%253DDEMO&p=2", "https://a.example/?to=x&p=2"],
    ["https://a.example/?xsec%5Ftoken=DEMO&b=1", "https://a.example/?b=1"],
    ["https://a.example/?xsec_token=abc!DEMO", "https://a.example/"],
    ["https://a.example/?xsec_token=DEMO. Next", "https://a.example/. Next"],
    ["怎么看 xsec_token 是什么？a?b=1&c=2", "怎么看 xsec_token 是什么？a?b=1&c=2"]
  ])("cleans %s", async (text, expected) => {
    const { stripShareSecrets } = await import("../src/core/security");
    expect(stripShareSecrets(text)).toBe(expected);
  });
});

describe("marks a reader adds to the source region", () => {
  const region = async (body: string) => {
    const { MANAGED_START, MANAGED_END } = await import("../src/core/markdown");
    return `${MANAGED_START}\n## 原始内容\n\n${body}\n\n## 原始图片\n\n（公开页面未提供可归档图片）\n${MANAGED_END}`;
  };
  const refresh = async (marked: string, next: string, eol = "\n") => {
    const { mergeManagedBlock } = await import("../src/core/markdown");
    return mergeManagedBlock(`---\na: 1\n---\n\n${await region(marked)}\n`.replace(/\n/g, eol), await region(next));
  };

  it.each(["\n", "\r\n"])("carries marks over whatever the line ending (%j)", async (eol) => {
    const merged = await refresh("==甲== ^a\n乙", "乙\n甲", eol);
    expect(merged.content.replace(/\r\n/g, "\n")).toContain("乙\n==甲== ^a");
    expect(merged.keptEarlier).toBeUndefined();
  });

  it("keeps an ID on its own line under the same paragraph", async () => {
    const merged = await refresh("甲\n\n^a\n\n乙", "新\n\n甲\n\n乙");
    expect(merged.content).toContain("甲\n\n^a\n\n乙");
    expect(merged.keptEarlier).toBeUndefined();
  });

  it("keeps the mark on the right one of two equal lines", async () => {
    expect((await refresh("同一句\n==同一句==", "同一句\n同一句")).content).toContain("同一句\n==同一句==");
  });

  it("carries a highlight over two lines, or keeps the old text when one of them is gone", async () => {
    expect((await refresh("==甲\n乙==\n丙", "新\n甲\n乙\n丙")).content).toContain("新\n==甲\n乙==\n丙");
    const gone = await refresh("==甲\n乙==", "甲\n新");
    expect(gone.keptEarlier).toBe(true);
    expect(gone.content).toContain("甲\n新\n\n## 原始图片");
    expect(gone.content.split("## 刷新前的来源区")[1]).toContain("==甲\n乙==");
  });

  it("keeps the old text instead of guessing when the number of equal lines changed", async () => {
    const merged = await refresh("==甲==\n甲", "甲");
    expect(merged.keptEarlier).toBe(true);
    expect(merged.content.split("## 原始图片")[0]).not.toContain("==甲==");
  });

  it("keeps a mark on the author line when that line changed", async () => {
    const { mergeManagedBlock, MANAGED_START } = await import("../src/core/markdown");
    const withAuthor = async (author: string) => (await region("甲")).replace(MANAGED_START, `${MANAGED_START}\n> ${author}`);
    const merged = mergeManagedBlock(await withAuthor("旧作者 ^by"), await withAuthor("新作者"));
    expect(merged.keptEarlier).toBe(true);
    expect(merged.content.split("## 刷新前的来源区")[1]).toContain("旧作者 ^by");
  });

  it("does not take a divider or escaped signs in the post for a mark", async () => {
    const merged = await refresh("=====\n\\[a\\] \\^b \\`c\\`", "全新的正文");
    expect(merged.keptEarlier).toBeUndefined();
    expect(merged.content).not.toContain("=====");
  });
});

it("says the new refresh messages in every interface language", async () => {
  const { Strings } = await import("../src/ui/i18n");
  const { UNSAFE_AI_ADDRESS } = await import("../src/core/security");
  for (const text of [
    UNSAFE_AI_ADDRESS,
    "这次没读到可信的完整正文，存下的可能是摘要或提示页文字；请打开原帖核对。",
    "写入前这篇笔记换成了别的来源（多半是同步）；没有写入，请重新导入。",
    "你标注过的句子在新正文里找不到了；刷新前的原文留在来源区下面的“刷新前的来源区”。",
    "图片沿用上次存的 2 张：原帖这次给出 1 张，没能逐张核对，可能和新正文对不上。"
  ]) expect(new Strings("en").diagnostic(text).replace("“刷新前的来源区”", "")).not.toMatch(/[\u4e00-\u9fff]/);
});
