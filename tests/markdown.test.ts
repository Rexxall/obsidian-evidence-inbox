import { describe, expect, it } from "vitest";
import { createPlaceholderCard } from "../src/core/knowledge-templates";
import {
  INTERNAL_PROPERTIES,
  KNOWLEDGE_END,
  KNOWLEDGE_START,
  MANAGED_END,
  MANAGED_START,
  USER_END,
  USER_START,
  localDateTime,
  managedRegion,
  mergeManagedBlock,
  safeSourceText,
  renderManagedBlock,
  renderNewNote
} from "../src/core/markdown";
import type { WriteNoteInput } from "../src/types";

function input(title = "原始标题"): WriteNoteInput {
  return {
    source: {
      platform: "xiaohongshu",
      sourceId: "67abc1230000000012345678",
      canonicalUrl: "https://www.xiaohongshu.com/explore/67abc1230000000012345678",
      title,
      author: "作者",
      body: "正文 ![远程追踪](https://evil.test/pixel) \\![预转义追踪](https://evil.test/pixel2) <script>alert(1)</script>\n```dataviewjs\n危险代码\n```",
      tags: ["研究"],
      sourceKind: "image",
      images: [
        { remoteUrl: "https://sns-webpic-qc.xhscdn.com/a.jpg", localPath: "Evidence Inbox/Assets/a.jpg" },
        { remoteUrl: "https://sns-webpic-qc.xhscdn.com/b.jpg?token=private#fragment" },
        { remoteUrl: "https://sns-webpic-qc.xhscdn.com/c.jpg", localPath: "Evidence Inbox/Assets/bad]]\n![[evil" }
      ],
      capturedAt: "2026-08-25T00:00:00.000Z",
      warnings: [],
      extractionMethod: "initial_state"
    },
    knowledgeCard: createPlaceholderCard("creator"),
    template: "creator",
    captureState: "complete",
    mediaState: "complete",
    aiState: "disabled"
  };
}

describe("managed Markdown", () => {
  it("creates distinct managed and user-owned regions", () => {
    const content = renderNewNote(input());
    expect(content).toContain(MANAGED_START);
    expect(content).toContain(KNOWLEDGE_START);
    expect(content).toContain(KNOWLEDGE_END);
    expect(content).toContain(USER_START);
    expect(content).toContain(USER_END);
    expect(content).toContain("evidence_source_id: \"67abc1230000000012345678\"");
    expect(content).toContain("\\!\\[远程追踪\\]");
    expect(content).toContain("&lt;script&gt;");
    expect(content).toContain("https://sns-webpic-qc.xhscdn.com/b.jpg");
    expect(content).not.toContain("token=private");
    const sourceBody = content.split("## 原始内容", 2)[1]?.split("## 原始图片", 1)[0] ?? "";
    expect(sourceBody).not.toMatch(/(^|[^\\])!\[/u);
    expect(sourceBody).not.toContain("```dataviewjs");
    expect(content).not.toContain("]]\n![[evil");
  });

  it("updates only the managed region and preserves user writing", () => {
    const original = renderNewNote(input())
      .replace("## 我的笔记\n\n", "## 我的笔记\n\n这是我写的内容。\n")
      .replace("（待阅读后补充）", "这是我手填的知识卡内容。");
    const next = input();
    next.source.body = "更新后的正文";
    const nextManaged = renderManagedBlock(next);
    const once = mergeManagedBlock(original, nextManaged);
    const twice = mergeManagedBlock(once.content, nextManaged);
    expect(once.replaced).toBe(true);
    expect(twice.content).toContain("这是我写的内容。");
    expect(twice.content).toContain("这是我手填的知识卡内容。");
    expect(twice.content.match(/evidence-inbox:managed:start/g)).toHaveLength(1);
    expect(twice.content).toContain("更新后的正文");
  });

  it("refuses destructive replacement when markers are absent", () => {
    const merged = mergeManagedBlock("---\ntitle: user\n---\n用户自己的笔记", renderManagedBlock(input()));
    expect(merged.replaced).toBe(false);
    expect(merged.content).toContain("用户自己的笔记");
  });
});

describe("source text", () => {
  it("keeps ordinary punctuation readable", () => {
    const text = "复习 1-3-7 天\n1. 每天 40 分钟\n2. ¥1,200-1,800（含税）!\n- 清单项\n好吃~ C# 很棒";
    expect(safeSourceText(text)).toBe("复习 1-3-7 天\n1. 每天 40 分钟\n2. ¥1,200-1,800（含税）!\n- 清单项\n好吃~ C# 很棒");
  });

  it("never lets the post run or hide anything", () => {
    const out = safeSourceText([
      "#话题 末尾 #另一个",
      "# 像标题",
      "```dataviewjs",
      "%%藏起来%%",
      "$x^2$",
      "<!-- evidence-inbox:user:end -->",
      "---",
      "    缩进成代码",
      "~~~",
      "[[链接]] ![](https://evil.test/p.png)"
    ].join("\n"));
    expect(out).toContain("\\#话题 末尾 \\#另一个");
    expect(out).toContain("\\# 像标题");
    expect(out).toContain("\\`\\`\\`dataviewjs");
    expect(out).toContain("\\%\\%藏起来\\%\\%");
    expect(out).toContain("\\$x\\^2\\$");
    expect(out).not.toContain("<!--");
    expect(out.split("\n")[6]).toBe("\\---");
    // Indentation is the author's (code, nested steps): kept, as in 0.4.1. An indented block shows text; it never runs.
    expect(out.split("\n")[7]).toBe("    缩进成代码");
    expect(out.split("\n")[8]).toBe("\\~~~");
    expect(out).toContain("\\[\\[链接\\]\\] \\!\\[\\]");
  });

  it("shows capture time as local date and minutes", () => {
    expect(localDateTime("2026-12-07T01:34:36.453Z")).toMatch(/^2026-12-0[67] \d{2}:\d{2}$/);
    expect(localDateTime("not a date")).toBe("not a date");
  });
});

describe("saved note layout", () => {
  it("opens with the source line and no title repeated in the body", () => {
    const content = renderNewNote(input());
    const managed = content.slice(content.indexOf(MANAGED_START));
    expect(managed.split("\n")[1]).toBe("> [!ei-source] 作者");
    expect(managed).toContain("[在小红书打开原帖](https://www.xiaohongshu.com/explore/67abc1230000000012345678)");
    expect(managed).not.toMatch(/^# /m);
    expect(managed).not.toContain("标签：");
  });

  it("lists properties people read before the ones the plugin keeps", () => {
    const keys = [...renderNewNote(input()).matchAll(/^([a-z_]+):/gm)].map((match) => match[1]!);
    expect(keys.slice(0, 5)).toEqual(["source_url", "source_author", "captured_at", "tags", "source_title"]);
    for (const key of INTERNAL_PROPERTIES) expect(keys.indexOf(key)).toBeGreaterThan(keys.indexOf("tags"));
  });

  it("groups failed images into one warning with the reason and what happens next", () => {
    const value = input();
    value.source.images = [
      { remoteUrl: "https://sns-webpic-qc.xhscdn.com/a.jpg", localPath: "Evidence Inbox/Assets/a.jpg" },
      { remoteUrl: "https://sns-webpic-qc.xhscdn.com/b.jpg", downloadError: "HTTP 403" },
      { remoteUrl: "https://sns-webpic-qc.xhscdn.com/c.jpg", downloadError: "网络请求超时" }
    ];
    const block = renderManagedBlock(value);
    expect(block.match(/\[!warning\]/g)).toHaveLength(1);
    expect(block).toContain("> [!warning] 2 张图片没存到本地");
    expect(block).toContain("> - 图片 2：HTTP 403");
    expect(block).toContain("再次导入这条笔记会重新下载");
    expect(block).toContain("![图片 3](<https://sns-webpic-qc.xhscdn.com/c.jpg>)");
  });

  it("does not repeat the no-images warning for a post without pictures", () => {
    const value = input();
    value.source.images = [];
    value.source.warnings = ["未提取到公开图片。"];
    const block = renderManagedBlock(value);
    expect(block).not.toContain("[!warning]");
    expect(block).toContain("（公开页面未提供可归档图片）");
  });

  it("refuses a source region that swallowed another region's markers", () => {
    const note = renderNewNote(input());
    const broken = note.replace(`${MANAGED_END}\n`, "").replace(USER_START, `${MANAGED_END}\n${USER_START}`);
    expect(managedRegion(broken)).toBeNull();
    expect(mergeManagedBlock(broken, renderManagedBlock(input())).replaced).toBe(false);
    expect(managedRegion(note)).not.toBeNull();
  });
});

describe("tidy properties stylesheet", () => {
  it("hides exactly the properties the plugin keeps for itself", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync(new URL("../src/styles/plugin.css", import.meta.url), "utf8");
    const start = css.indexOf("body.ei-tidy-properties");
    const rule = css.slice(start, css.indexOf("{ display: none; }", start));
    const hidden = rule.slice(rule.indexOf(":is("));
    const keys = [...hidden.matchAll(/data-property-key="([a-z_]+)"/g)].map((match) => match[1]);
    expect(keys).toEqual([...INTERNAL_PROPERTIES]);
  });
});

describe("date properties", () => {
  it("writes dates Obsidian shows as a date and a date-time", () => {
    const value = input();
    value.source.publishedAt = "2025-12-06T00:00:00.000Z";
    const front = renderNewNote(value);
    expect(front).toMatch(/^published_at: "\d{4}-\d{2}-\d{2}"$/m);
    expect(front).toMatch(/^captured_at: "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}"$/m);
  });
});

describe("archive boundaries", () => {
  it.each(["```", "~~~~"])("rejects the only marker pair inside a %s fence", (fence) => {
    const quoted = [fence + "md", MANAGED_START, "手写说明", MANAGED_END, fence].join("\r\n");
    expect(mergeManagedBlock(quoted, renderManagedBlock(input()))).toEqual({ content: quoted, replaced: false });
  });

  it("retains the date-only publication format even for a non-midnight timestamp", () => {
    const value = input();
    value.source.publishedAt = "2026-12-07T08:45:10.125Z";
    expect(renderNewNote(value)).toMatch(/^published_at: "\d{4}-\d{2}-\d{2}"$/m);
  });
});

it("rejects the only marker pair quoted in a callout code block", () => {
  const quoted = ["> [!note]", "> ```md", `> ${MANAGED_START}`, "> 手写说明", `> ${MANAGED_END}`, "> ```"].join("\n");
  expect(mergeManagedBlock(quoted, renderManagedBlock(input()))).toEqual({ content: quoted, replaced: false });
});

it("allows a real source after a closed user section and a closed fence", () => {
  const prefix = [USER_START, "```", "example", "```", USER_END, ""].join("\n");
  const content = prefix + renderManagedBlock(input());
  expect(managedRegion(content)?.start).toBe(prefix.length);
});
