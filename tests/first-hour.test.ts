import { describe, expect, it } from "vitest";
import { Strings } from "../src/ui/i18n";
import { managedFrontmatter, renderManagedBlock } from "../src/core/markdown";
import { SAMPLE_NOTE_ID, SAMPLE_URL } from "../src/core/sample";
import { folderOf } from "../src/core/paths";
import type { WriteNoteInput } from "../src/types";

describe("window language", () => {
  it("keeps the Chinese words and follows English and Japanese", () => {
    const zh = new Strings("zh"), en = new Strings("en"), ja = new Strings("ja");
    expect(zh.t("title")).toBe("导入小红书公开笔记");
    expect(zh.previewCount(2)).toBe("预览 2 条");
    expect(en.t("ribbon")).toBe("Import Xiaohongshu posts");
    expect(ja.importCount(3)).toBe("3 件を取り込む");
    expect(en.slipReason({ kind: "duplicate", label: "x", reason: "和上面重复，只读一次" }, 10)).toBe("Same as above; read once");
    expect(zh.slipReason({ kind: "duplicate", label: "x", reason: "和上面重复，只读一次" }, 10)).toBe("和上面重复，只读一次");
    expect(en.progress("正在保存")).toBe("Saving");
  });

  it("reads the app language", () => {
    (globalThis as { __obsidianLanguage?: string }).__obsidianLanguage = "ja";
    expect(new Strings().lang).toBe("ja");
    (globalThis as { __obsidianLanguage?: string }).__obsidianLanguage = "zh-TW";
    expect(new Strings().lang).toBe("zh");
    delete (globalThis as { __obsidianLanguage?: string }).__obsidianLanguage;
  });
});

describe("first-hour fixes", () => {
  it("names the whole folder a note lands in", () => {
    expect(folderOf("Evidence Inbox/小红书/示例.md")).toBe("Evidence Inbox/小红书/");
    expect(folderOf("note.md", "the vault root")).toBe("the vault root");
  });

  it("gives the sample no link to a post that does not exist", () => {
    const sample: WriteNoteInput = {
      source: {
        platform: "xiaohongshu", sourceId: SAMPLE_NOTE_ID, canonicalUrl: SAMPLE_URL, title: "示例", author: "林间小记（示例）",
        body: "正文", tags: [], images: [], capturedAt: "2026-12-10T00:00:00.000Z", warnings: []
      },
      card: null, template: "raw", relativeImagePaths: []
    } as unknown as WriteNoteInput;
    const block = renderManagedBlock(sample);
    expect(block).not.toContain(SAMPLE_URL);
    expect(block).toContain("示例笔记，没有原帖可打开");
    expect(managedFrontmatter(sample)).not.toHaveProperty("source_url");
  });
});
