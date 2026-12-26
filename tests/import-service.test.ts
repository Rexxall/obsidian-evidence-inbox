import { describe, expect, it } from "vitest";
import { TFile, type App } from "obsidian";
import { EvidenceImportService } from "../src/import/import-service";
import { normalizeSettings } from "../src/settings";
import { EvidenceVaultWriter } from "../src/vault/vault-writer";
import type { EvidenceSource, PreviewFailure, PreviewSuccess } from "../src/types";
import type { HttpGateway, HttpBinaryResponse, HttpTextResponse } from "../src/network/http";
import type { KnowledgeAi } from "../src/network/ai-client";
import { parseXhsPage } from "../src/core/xhs-parser";
import { MANAGED_END, MANAGED_START, USER_END, USER_START } from "../src/core/markdown";
import { SAMPLE_IMAGE_URLS, SAMPLE_NOTE_ID, SAMPLE_PAGE_HTML, SAMPLE_URL, SampleHttpGateway } from "../src/core/sample";
import { MediaDownloader } from "../src/network/media-downloader";
import { Strings } from "../src/ui/i18n";
import { AiError, resolveProvider, type CompleteOptions } from "../src/vendor/rex-ai-kit/index";

/** Stands in for the shared AI client: a key is present, replies come from `reply`. */
function fakeAi(reply: () => string): KnowledgeAi & { calls: Array<Omit<CompleteOptions, "model">> } {
  const calls: Array<Omit<CompleteOptions, "model">> = [];
  return {
    calls,
    hasKey: () => true,
    provider: (slot) => resolveProvider(slot, "zh"),
    complete: async (_slot, options) => {
      calls.push(options);
      return { text: reply() };
    }
  };
}

interface FakeFile {
  path: string;
  extension?: string;
}

function parseFrontmatter(content: string): Record<string, unknown> {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const result: Record<string, unknown> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    const raw = line.slice(separator + 1).trim();
    try { result[key] = JSON.parse(raw); } catch { result[key] = raw; }
  }
  return result;
}

function fakeApp(cacheEnabled = true, blockedFolder = ""): {
  app: App;
  textFiles: Map<string, string>;
  frontmatter: Map<string, Record<string, unknown>>;
  binaryFiles: Map<string, ArrayBuffer>;
  setProcessInterleave: (callback: ((content: string) => string) | null) => void;
  setFrontmatterFailure: (value: boolean) => void;
} {
  const textFiles = new Map<string, string>();
  const binaryFiles = new Map<string, ArrayBuffer>();
  const folders = new Set<string>();
  const fileObjects = new Map<string, FakeFile>();
  const frontmatter = new Map<string, Record<string, unknown>>();
  let processInterleave: ((content: string) => string) | null = null;
  let frontmatterFailure = false;
  const vault = {
    adapter: {
      exists: async (path: string) => textFiles.has(path) || binaryFiles.has(path) || folders.has(path)
    },
    createFolder: async (path: string) => {
      if (path === blockedFolder) throw new Error("folder blocked");
      folders.add(path);
    },
    create: async (path: string, content: string) => {
      if (textFiles.has(path)) throw new Error("already exists");
      const file = Object.assign(new TFile(), { path, extension: path.split(".").pop() ?? "" });
      textFiles.set(path, content);
      fileObjects.set(path, file);
      frontmatter.set(path, parseFrontmatter(content));
      return file;
    },
    createBinary: async (path: string, content: ArrayBuffer) => {
      // Like Obsidian: creating never replaces a file that is already there.
      if (binaryFiles.has(path) || textFiles.has(path) || folders.has(path)) throw new Error("File already exists.");
      binaryFiles.set(path, content);
      const file = Object.assign(new TFile(), { path, extension: path.split(".").pop() ?? "" });
      fileObjects.set(path, file);
      return file;
    },
    modifyBinary: async (file: FakeFile, content: ArrayBuffer) => { binaryFiles.set(file.path, content); },
    delete: async (file: FakeFile) => {
      binaryFiles.delete(file.path);
      fileObjects.delete(file.path);
    },
    readBinary: async (file: FakeFile) => binaryFiles.get(file.path) ?? new ArrayBuffer(0),
    getAbstractFileByPath: (path: string) => fileObjects.get(path) ?? null,
    read: async (file: FakeFile) => textFiles.get(file.path) ?? "",
    modify: async (file: FakeFile, content: string) => { textFiles.set(file.path, content); },
    process: async (file: FakeFile, callback: (content: string) => string) => {
      const latest = processInterleave ? processInterleave(textFiles.get(file.path) ?? "") : textFiles.get(file.path) ?? "";
      processInterleave = null;
      textFiles.set(file.path, callback(latest));
    },
    getMarkdownFiles: () => [...fileObjects.values()].filter((file) => file.path.endsWith(".md"))
  };
  const app = {
    vault,
    metadataCache: {
      // Like Obsidian: a full path, or a shortened one such as the file name alone.
      getFirstLinkpathDest: (link: string) => fileObjects.get(link) ?? [...fileObjects.values()].find((file) => file.path.endsWith(`/${link}`)) ?? null,
      getFileCache: (file: FakeFile) => cacheEnabled ? { frontmatter: frontmatter.get(file.path) ?? {} } : null
    },
    fileManager: {
      processFrontMatter: async (file: FakeFile, callback: (value: Record<string, unknown>) => void) => {
        if (frontmatterFailure) throw new Error("frontmatter blocked");
        const value = frontmatter.get(file.path) ?? {};
        callback(value);
        frontmatter.set(file.path, value);
      }
    }
  };
  return {
    app: app as unknown as App,
    textFiles,
    frontmatter,
    binaryFiles,
    setProcessInterleave: (callback) => { processInterleave = callback; },
    setFrontmatterFailure: (value) => { frontmatterFailure = value; }
  };
}

class FakeHttp implements HttpGateway {
  binaryCalls = 0;
  postCalls = 0;
  constructor(private readonly binaryError = false) {}
  async getText(): Promise<HttpTextResponse> { throw new Error("not used"); }
  async postJson(): Promise<HttpTextResponse> {
    this.postCalls += 1;
    throw new Error("AI unavailable");
  }
  async getBinary(): Promise<HttpBinaryResponse> {
    this.binaryCalls += 1;
    if (this.binaryError) throw new Error("network image failure");
    return {
      status: 200,
      headers: { "content-type": "image/png" },
      arrayBuffer: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer
    };
  }
}

EvidenceImportService.pageGapMs = 0;

class CountingPageHttp extends FakeHttp {
  inFlight = 0;
  maxInFlight = 0;
  override async getText(url = ""): Promise<HttpTextResponse> {
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    this.inFlight -= 1;
    const id = url.match(/[0-9a-f]{24}/)?.[0] ?? "67abc1230000000066666666";
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      text: `<script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{"note":{"id":"${id}","title":"标题 ${id.slice(-2)}","desc":"正文","user":{"nickname":"作者"}}}}}};</script>`
    };
  }
}

class SameNoteHttp extends FakeHttp {
  override async getText(): Promise<HttpTextResponse> {
    const id = "67abc1230000000066666666";
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      text: `<script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{"note":{"id":"${id}","title":"同一来源","desc":"正文","user":{"nickname":"作者"}}}}}};</script>`
    };
  }
}

function source(id = "67abc1230000000012345678", withImage = false): EvidenceSource {
  return {
    platform: "xiaohongshu",
    sourceId: id,
    canonicalUrl: `https://www.xiaohongshu.com/explore/${id}`,
    title: "可重复导入的来源",
    author: "作者",
    body: "正文",
    tags: ["测试"],
    sourceKind: withImage ? "image" : "unknown",
    images: withImage ? [{ remoteUrl: "https://sns-webpic-qc.xhscdn.com/a.png" }] : [],
    capturedAt: "2026-08-25T00:00:00.000Z",
    warnings: [],
    extractionMethod: "initial_state"
  };
}

function preview(value: EvidenceSource): PreviewSuccess {
  return {
    kind: "success",
    inputUrl: value.canonicalUrl,
    source: value,
    plannedPath: `Evidence Inbox/小红书/${value.sourceId}.md`
  };
}

describe("page requests", () => {
  it("reads public pages one at a time", async () => {
    const { app } = fakeApp();
    const http = new CountingPageHttp();
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    const urls = ["01", "02", "03", "04"].map((tail) => `https://www.xiaohongshu.com/explore/67abc12300000000123456${tail}`);
    const previews = await service.preview(urls);
    expect(previews.every((item) => item.kind === "success")).toBe(true);
    expect(http.maxInFlight).toBe(1);
  });
});

describe("batch import transaction", () => {
  it("is idempotent across three imports and preserves user notes", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source());
    const options = { template: "raw" as const, localizeImages: false, generateWithAi: false };

    const first = await service.importPreviews([item], options);
    expect(first.results[0]?.outcome).toBe("created");
    const notePath = first.results[0]?.path;
    expect(notePath).toBeTruthy();
    textFiles.set(notePath!, textFiles.get(notePath!)!.replace("## 我的笔记\n\n", "## 我的笔记\n\n我的判断不会被覆盖。\n"));

    const second = await service.importPreviews([item], options);
    const third = await service.importPreviews([item], options);
    expect(second.results[0]?.outcome).toBe("updated");
    expect(third.results[0]?.outcome).toBe("updated");
    const sourceNotes = [...textFiles.keys()].filter((path) => path.startsWith(settings.captureFolder));
    expect(sourceNotes).toHaveLength(1);
    expect(textFiles.get(notePath!)).toContain("我的判断不会被覆盖。");
  });

  it("preserves a hand-edited knowledge card and user tags on source refresh", async () => {
    const { app, textFiles, frontmatter } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const firstSource = source();
    firstSource.publishedAt = "2026-08-20T00:00:00.000Z";
    const item = preview(firstSource);
    const first = await service.importPreviews(
      [item],
      { template: "creator", localizeImages: false, generateWithAi: false }
    );
    const notePath = first.results[0]?.path ?? "";
    const publicationDate = frontmatter.get(notePath)?.published_at;
    expect(publicationDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    textFiles.set(notePath, (textFiles.get(notePath) ?? "").replace(
      "（待阅读后补充）",
      "我手填的卡片不会丢。"
    ));
    const metadata = frontmatter.get(notePath) ?? {};
    metadata.tags = ["evidence-inbox", "我的标签"];
    metadata.knowledge_template = "creator";
    metadata.ai_status = "disabled";
    frontmatter.set(notePath, metadata);

    const updated = source();
    updated.title = "刷新后的来源标题";
    updated.body = "刷新后的来源正文";
    await service.importPreviews(
      [preview(updated)],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );
    expect(textFiles.get(notePath)).toContain("我手填的卡片不会丢。");
    expect(textFiles.get(notePath)).toContain("刷新后的来源正文");
    // source_title is written once; a refresh never replaces it, since in a 0.4.1 note it can be the user's own.
    expect(frontmatter.get(notePath)?.source_title).toBe("可重复导入的来源");
    expect(frontmatter.get(notePath)?.tags).toEqual(expect.arrayContaining(["我的标签", "evidence-inbox"]));
    expect(frontmatter.get(notePath)?.knowledge_template).toBe("creator");
    expect(frontmatter.get(notePath)?.published_at).toBe(publicationDate);
  });

  it("finds an existing source even while the metadata cache is unavailable", async () => {
    const { app, textFiles } = fakeApp(false);
    const settings = normalizeSettings({});
    const firstService = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source("67abc1230000000077777777"));
    await firstService.importPreviews([item], { template: "raw", localizeImages: false, generateWithAi: false });
    const reloadedService = new EvidenceImportService(app, settings, new FakeHttp());
    const second = await reloadedService.importPreviews([item], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(second.results[0]?.outcome).toBe("updated");
    expect([...textFiles.keys()].filter((path) => path.startsWith(settings.captureFolder))).toHaveLength(1);
  });

  it("finds sources from the metadata cache without reading note bodies", async () => {
    const { app } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source("67abc1230000000088888888"));
    await service.importPreviews([item], { template: "raw", localizeImages: false, generateWithAi: false });
    await app.vault.create("普通笔记.md", "没有 frontmatter 的笔记");
    const cache = app.metadataCache as unknown as { getFileCache: (file: { path: string }) => unknown };
    const getFileCache = cache.getFileCache;
    cache.getFileCache = (file) => file.path === "普通笔记.md" ? {} : getFileCache(file);
    let reads = 0;
    const vault = app.vault as unknown as { read: (file: unknown) => Promise<string> };
    const read = vault.read;
    vault.read = async (file) => { reads += 1; return read(file); };
    const reloaded = new EvidenceImportService(app, settings, new FakeHttp());
    await reloaded.importPreviews([item], { template: "raw", localizeImages: false, generateWithAi: false });
    // One read: the managed-block check on the matched note. The plain note is never opened.
    expect(reads).toBe(1);
  });

  it("adds the note class to new notes, refreshed notes and reports, keeping existing classes", async () => {
    const { app, textFiles, frontmatter } = fakeApp();
    const settings = normalizeSettings({ noteCssClass: "ih-receipt" });
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source("67abc1230000000099999999"));
    const options = { template: "raw" as const, localizeImages: false, generateWithAi: false };
    const first = await service.importPreviews([item], options);
    const notePath = first.results[0]?.path ?? "";
    expect(frontmatter.get(notePath)?.cssclasses).toEqual(["ih-receipt"]);
    frontmatter.set(notePath, { ...frontmatter.get(notePath), cssclasses: undefined, cssclass: "wide" });
    await service.importPreviews([item], options);
    expect(frontmatter.get(notePath)?.cssclass).toBeUndefined();
    expect(frontmatter.get(notePath)?.cssclasses).toEqual(["wide", "ih-receipt"]);
    const reportPath = await new EvidenceVaultWriter(app, settings).writeReport(first.results);
    expect(textFiles.get(reportPath)).toContain('cssclasses: ["ih-receipt"]');
  });

  it("adds no class by default", async () => {
    const { app, textFiles } = fakeApp();
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp());
    const first = await service.importPreviews([preview(source("67abc1230000000055555555"))], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(textFiles.get(first.results[0]?.path ?? "")).not.toContain("cssclasses");
  });

  it("preserves an editor change that lands immediately before the atomic source refresh", async () => {
    const { app, textFiles, setProcessInterleave } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source("67abc1230000000044444444"));
    const first = await service.importPreviews([item], { template: "raw", localizeImages: false, generateWithAi: false });
    const path = first.results[0]?.path ?? "";
    setProcessInterleave((content) => content.replace("## 我的笔记\n\n", "## 我的笔记\n\n刚刚自动保存的文字。\n"));
    await service.importPreviews([item], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(textFiles.get(path)).toContain("刚刚自动保存的文字。");
  });

  it("reports a partial refresh if YAML metadata cannot be updated after the source body", async () => {
    const { app, textFiles, setFrontmatterFailure } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source("67abc1230000000044444445"));
    const first = await service.importPreviews(
      [item],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );
    const path = first.results[0]?.path ?? "";
    item.source.body = "正文已完成刷新";
    setFrontmatterFailure(true);

    const second = await service.importPreviews(
      [item],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );

    expect(second.results[0]?.outcome).toBe("partial");
    expect(second.results[0]?.reason).toContain("YAML");
    expect(textFiles.get(path)).toContain("正文已完成刷新");
  });

  it("gives two different posts with the same title their own notes", async () => {
    const { app, textFiles } = fakeApp();
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null);
    const batch = await service.importPreviews(
      [preview(source("67abc1230000000000000001")), preview(source("67abc1230000000000000002"))],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );
    expect(batch.results.map((result) => result.path)).toEqual([
      "Evidence Inbox/小红书/可重复导入的来源.md",
      "Evidence Inbox/小红书/可重复导入的来源-2.md"
    ]);
    expect([...textFiles.keys()].filter((path) => path.startsWith("Evidence Inbox/小红书/"))).toHaveLength(2);
  });

  it("leaves a note saved by 0.4.1 or earlier under its name, in its property order, with the user's writing", async () => {
    const { app, textFiles, frontmatter } = fakeApp();
    const id = "67abc1230000000012345678";
    // Written exactly as 0.4.1 did: `<title>--<id>.md`, internal properties first, ISO timestamps.
    const oldPath = `Evidence Inbox/小红书/可重复导入的来源--${id}.md`;
    const oldNote = [
      "---",
      'evidence_inbox_version: "1"',
      'platform: "xiaohongshu"',
      `evidence_source_id: "${id}"`,
      `source_url: "https://www.xiaohongshu.com/explore/${id}"`,
      'source_author: "作者"',
      'source_kind: "unknown"',
      'extraction_method: "initial_state"',
      'captured_at: "2026-08-25T00:00:00.000Z"',
      'capture_status: "complete"',
      'media_status: "none"',
      'ai_status: "disabled"',
      'knowledge_template: "creator"',
      'source_tags: ["测试"]',
      'tags: ["evidence-inbox", "source/xiaohongshu", "测试", "我的标签"]',
      'my_rating: "5"',
      "---",
      "",
      MANAGED_START,
      "# 可重复导入的来源",
      "",
      "## 原始内容",
      "",
      "旧正文",
      MANAGED_END,
      "",
      "<!-- evidence-inbox:knowledge:user-owned:start -->",
      "我手填的旧卡片。",
      "<!-- evidence-inbox:knowledge:user-owned:end -->",
      "",
      USER_START,
      "## 我的笔记",
      "",
      "旧笔记里我写的话。",
      USER_END,
      ""
    ].join("\n");
    await app.vault.create(oldPath, oldNote);
    const keysBefore = Object.keys(frontmatter.get(oldPath) ?? {});

    const service = new EvidenceImportService(app, normalizeSettings({ defaultTemplate: "creator" }), new FakeHttp(), null);
    const updated = source(id);
    updated.body = "刷新后的正文";
    const planned = await new EvidenceVaultWriter(app, normalizeSettings({})).plannedPath(updated.title, id);
    expect(planned).toBe(oldPath);
    const result = await service.importPreviews(
      [{ ...preview(updated), plannedPath: oldPath }],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );

    expect(result.results[0]?.outcome).toBe("updated");
    expect(result.results[0]?.path).toBe(oldPath);
    // No second note under the new name, and the old one keeps its name.
    expect([...textFiles.keys()].filter((path) => path.startsWith("Evidence Inbox/小红书/"))).toEqual([oldPath]);
    const content = textFiles.get(oldPath)!;
    expect(content).toContain("刷新后的正文");
    expect(content).toContain("我手填的旧卡片。");
    expect(content).toContain("旧笔记里我写的话。");
    // Properties the note had stay where they were; the one property this version adds goes after them.
    const keysAfter = Object.keys(frontmatter.get(oldPath) ?? {});
    expect(keysAfter.slice(0, keysBefore.length)).toEqual(keysBefore);
    expect(keysAfter.slice(keysBefore.length)).toEqual(["source_title"]);
    expect(frontmatter.get(oldPath)?.my_rating).toBe("5");
    expect(frontmatter.get(oldPath)?.knowledge_template).toBe("creator");
  });

  it("skips a refresh when the source end marker was moved below the knowledge card", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp(), null);
    const first = await service.importPreviews([preview(source())], { template: "creator", localizeImages: false, generateWithAi: false });
    const path = first.results[0]!.path!;
    const moved = textFiles.get(path)!
      .replace(`${MANAGED_END}\n`, "")
      .replace("（待阅读后补充）", "我手填的卡片")
      .replace(USER_START, `${MANAGED_END}\n\n${USER_START}`);
    textFiles.set(path, moved);
    const updated = source();
    updated.body = "新正文";
    const second = await new EvidenceImportService(app, settings, new FakeHttp(), null)
      .importPreviews([preview(updated)], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(second.results[0]?.outcome).toBe("skipped");
    expect(textFiles.get(path)).toContain("我手填的卡片");
    expect(textFiles.get(path)).not.toContain("新正文");
  });

  it("marks two different short links that resolve to one note as a batch duplicate", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new SameNoteHttp());
    const items = await service.preview([
      "https://xhslink.cn/a/firstCode",
      "https://xhslink.cn/a/secondCode"
    ]);
    expect(items[0]?.kind).toBe("success");
    expect(items[1]?.kind).toBe("success");
    expect(items[1]?.kind === "success" && items[1].batchDuplicate).toBe(true);
    const batch = await service.importPreviews(items, {
      template: "raw",
      localizeImages: false,
      generateWithAi: false
    });
    expect(batch.results.map((result) => result.outcome)).toEqual(["created", "skipped"]);
    expect([...textFiles.keys()].filter((path) => path.startsWith(settings.captureFolder))).toHaveLength(1);
  });

  it("skips an unmanaged same-source conflict before image or AI network work", async () => {
    const { app, textFiles } = fakeApp();
    const id = "67abc1230000000055555555";
    await app.vault.create("existing-user-note.md", `---\nevidence_source_id: "${id}"\n---\n用户原文`);
    const settings = normalizeSettings({ aiEnabled: true });
    const http = new FakeHttp();
    const ai = fakeAi(() => "{}");
    const service = new EvidenceImportService(app, settings, http, ai);
    const batch = await service.importPreviews(
      [preview(source(id, true))],
      { template: "creator", localizeImages: true, generateWithAi: true }
    );
    expect(batch.results[0]?.outcome).toBe("skipped");
    expect(http.binaryCalls).toBe(0);
    expect(http.postCalls).toBe(0);
    expect(ai.calls).toHaveLength(0);
    expect(textFiles.get("existing-user-note.md")).toContain("用户原文");
  });

  it("continues after a failed item and writes an itemized report", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const failed: PreviewFailure = {
      kind: "failure",
      inputUrl: "https://xhslink.cn/o/profile",
      displayUrl: "https://xhslink.cn/o/profile",
      reason: "不是公开笔记",
      recovery: "请换用公开笔记链接。"
    };
    const batch = await service.importPreviews(
      [failed, preview(source("67abc1230000000099999999"))],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );
    expect(batch.results.map((result) => result.outcome)).toEqual(["failed", "created"]);
    expect(batch.reportPath).toBeTruthy();
    expect(textFiles.get(batch.reportPath!)).toContain("不是公开笔记");
    expect(textFiles.get(batch.reportPath!)).toContain("](</Evidence%20Inbox/");
  });

  it("marks an Open Graph-only archive as partial even when it has body text", async () => {
    const { app } = fakeApp();
    const settings = normalizeSettings({});
    const metadataSource = source("67abc1230000000010101010");
    metadataSource.extractionMethod = "open_graph";
    const batch = await new EvidenceImportService(app, settings, new FakeHttp()).importPreviews(
      [preview(metadataSource)],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );
    expect(batch.results[0]?.outcome).toBe("partial");
  });

  it("saves a partial note when image and AI calls fail", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({ aiEnabled: false });
    const service = new EvidenceImportService(app, settings, new FakeHttp(true));
    const batch = await service.importPreviews(
      [preview(source("67abc1230000000088888888", true))],
      { template: "creator", localizeImages: true, generateWithAi: true }
    );
    expect(batch.results[0]?.outcome).toBe("partial");
    const note = textFiles.get(batch.results[0]?.path ?? "") ?? "";
    expect(note).toContain("network image failure");
    expect(note).toContain("AI 尚未完成配置");
    expect(note).toContain("## 我的笔记");
  });

  it("still archives the source when the media folder cannot be created", async () => {
    const { app, textFiles } = fakeApp(true, "Evidence Inbox/Assets");
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const batch = await service.importPreviews(
      [preview(source("67abc1230000000033333333", true))],
      { template: "raw", localizeImages: true, generateWithAi: false }
    );
    expect(batch.results[0]?.outcome).toBe("partial");
    expect(textFiles.get(batch.results[0]?.path ?? "")).toContain("图片目录不可用");
  });

  it("preserves an existing local image reference when refresh localization is off", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const service = new EvidenceImportService(app, settings, new FakeHttp());
    const item = preview(source("67abc1230000000022222222", true));
    const first = await service.importPreviews(
      [item],
      { template: "raw", localizeImages: true, generateWithAi: false }
    );
    const path = first.results[0]?.path ?? "";
    expect(textFiles.get(path)).toContain("![[Evidence Inbox/Assets/67abc1230000000022222222-01.png]]");
    await service.importPreviews(
      [item],
      { template: "raw", localizeImages: false, generateWithAi: false }
    );
    expect(textFiles.get(path)).toContain("![[Evidence Inbox/Assets/67abc1230000000022222222-01.png]]");
  });

  it("stops before the next item when the active import is cancelled", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const controller = new AbortController();
    const service = new EvidenceImportService(app, settings, new FakeHttp(), null, controller.signal);
    const operation = service.importPreviews(
      [
        preview(source("67abc1230000000011111111")),
        preview(source("67abc1230000000011111112"))
      ],
      { template: "raw", localizeImages: false, generateWithAi: false },
      (progress) => {
        if (progress.completed === 1) controller.abort();
      }
    );
    await expect(operation).rejects.toThrow("操作已取消");
    expect([...textFiles.keys()].filter((path) => path.startsWith(settings.captureFolder))).toHaveLength(1);
  });

  it("writes the knowledge card from the shared AI client with JSON mode and a timeout", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({ aiEnabled: true });
    const ai = fakeAi(() => JSON.stringify({ insight: "核心洞察来自 AI", claims: [], nextAction: "下一步" }));
    const service = new EvidenceImportService(app, settings, new FakeHttp(), ai);
    const batch = await service.importPreviews(
      [preview(source("67abc1230000000077777777"))],
      { template: "creator", localizeImages: false, generateWithAi: true }
    );
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]?.json).toBe(true);
    expect(ai.calls[0]?.timeoutMs).toBeGreaterThan(0);
    const path = batch.results[0]?.path ?? "";
    expect(textFiles.get(path)).toContain("核心洞察来自 AI");
  });

  it("keeps the note and names the service and next step when the AI call fails", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({ aiEnabled: true });
    const ai = fakeAi(() => { throw new AiError("HTTP 401", "auth", 401, undefined, "OpenAI"); });
    const service = new EvidenceImportService(app, settings, new FakeHttp(), ai);
    const batch = await service.importPreviews(
      [preview(source("67abc1230000000088888888"))],
      { template: "creator", localizeImages: false, generateWithAi: true }
    );
    const path = batch.results[0]?.path ?? "";
    expect(textFiles.get(path)).toContain("OpenAI：密钥被拒绝");
  });

  it("reports a reply without JSON as the service's unreadable reply", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({ aiEnabled: true });
    const ai = fakeAi(() => "这里没有 JSON");
    const service = new EvidenceImportService(app, settings, new FakeHttp(), ai);
    const batch = await service.importPreviews(
      [preview(source("67abc1230000000099999999"))],
      { template: "creator", localizeImages: false, generateWithAi: true }
    );
    const path = batch.results[0]?.path ?? "";
    expect(textFiles.get(path)).toContain("OpenAI：服务有回复，但格式读不出来");
  });
});

describe("bundled sample", () => {
  it("is a page the normal parser reads in full", () => {
    const parsed = parseXhsPage(SAMPLE_PAGE_HTML, { requestedUrl: SAMPLE_URL });
    expect(parsed.extractionMethod).toBe("initial_state");
    expect(parsed.title).toContain("示例");
    expect(parsed.author).toContain("示例");
    expect(parsed.body).toContain("虚构");
    expect(parsed.tags).toEqual(expect.arrayContaining(["示例", "学习方法"]));
    expect(parsed.images.map((image) => image.remoteUrl)).toEqual(SAMPLE_IMAGE_URLS);
  });

  it("answers only its own page and never goes online", async () => {
    const gateway = new SampleHttpGateway();
    await expect(gateway.getText("https://www.xiaohongshu.com/explore/67abc1230000000012345678")).rejects.toThrow();
    await expect(gateway.getBinary("https://sns-webpic-qc.xhscdn.com/other.png")).rejects.toThrow();
    const picture = await gateway.getBinary(SAMPLE_IMAGE_URLS[0]!);
    expect(new Uint8Array(picture.arrayBuffer).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
    await expect(gateway.postJson()).rejects.toThrow();
  });

  it("previews and saves like a real import, with both blocks and a sample mark", async () => {
    const { app, textFiles, frontmatter } = fakeApp();
    const settings = normalizeSettings({ captureFolder: "Inbox/示例目标" });
    const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
    expect(previews).toHaveLength(1);
    const item = previews[0]!;
    if (item.kind !== "success") throw new Error("sample preview failed");
    expect(item.source.sample).toBe(true);
    expect(item.plannedPath.startsWith("Inbox/示例目标/")).toBe(true);
    expect(textFiles.size).toBe(0);

    const batch = await EvidenceImportService.forSample(app, settings)
      .importPreviews(previews, { template: "creator", localizeImages: true, generateWithAi: false });
    expect(batch.results[0]?.outcome).toBe("created");
    const path = batch.results[0]!.path!;
    expect(path.startsWith("Inbox/示例目标/")).toBe(true);
    const content = textFiles.get(path)!;
    expect(content).toContain(MANAGED_START);
    expect(content).toContain(MANAGED_END);
    expect(content).toContain("> [!ei-source] 林间小记（示例）");
    expect(content).toMatch(/!\[\[Evidence Inbox\/Assets\/0{23}1-01\.png\]\]/u);
    expect(content).not.toContain("没存到本地");
    expect(content).toContain(`${USER_START}\n## 我的笔记`);
    expect(content).toContain(USER_END);
    expect(content).toMatch(/^sample: true$/m);
    expect(frontmatter.get(path)?.sample).toBe(true);
  });
});

/** Answers every page with a post of the given title; counts page requests. */
class TitledPageHttp extends FakeHttp {
  pageCalls = 0;
  constructor(private readonly title: string) { super(); }
  override async getText(url = ""): Promise<HttpTextResponse> {
    this.pageCalls += 1;
    const id = url.match(/[0-9a-f]{24}/)?.[0] ?? "67abc1230000000066666666";
    return {
      status: 200,
      headers: { "content-type": "text/html" },
      text: `<script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{"note":{"id":"${id}","title":"${this.title}","desc":"正文","user":{"nickname":"作者"}}}}}};</script>`
    };
  }
}

describe("0.5.0 regressions", () => {
  const samplePicture = "Evidence Inbox/Assets/000000000000000000000001-01.png";

  it("does not overwrite a picture already at the sample's image path", async () => {
    const { app, binaryFiles } = fakeApp();
    const mine = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).buffer;
    await app.vault.createFolder("Evidence Inbox");
    await app.vault.createFolder("Evidence Inbox/Assets");
    await app.vault.createBinary(samplePicture, mine);
    const settings = normalizeSettings({});
    const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
    await EvidenceImportService.forSample(app, settings)
      .importPreviews(previews, { template: "raw", localizeImages: true, generateWithAi: false });
    expect(binaryFiles.get(samplePicture)).toBe(mine);
  });

  it("keeps an edited sample picture when the sample is tried again", async () => {
    const { app, binaryFiles } = fakeApp();
    const settings = normalizeSettings({});
    const run = async () => {
      const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
      return EvidenceImportService.forSample(app, settings)
        .importPreviews(previews, { template: "raw", localizeImages: true, generateWithAi: false });
    };
    await run();
    const annotated = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]).buffer;
    binaryFiles.set(samplePicture, annotated);
    const second = await run();
    // The note already embeds it, so it stays the sample's picture: kept as edited, and still embedded.
    expect(second.results[0]?.outcome).toBe("updated");
    expect(binaryFiles.get(samplePicture)).toBe(annotated);
  });

  it("keeps a source_title the user wrote when the note is refreshed", async () => {
    const { app, frontmatter } = fakeApp();
    const id = "67abc1230000000012345678";
    const path = `Evidence Inbox/小红书/可重复导入的来源--${id}.md`;
    await app.vault.create(path, [
      "---",
      `evidence_source_id: "${id}"`,
      'source_title: "我的译名"',
      "---",
      "",
      MANAGED_START,
      "旧正文",
      MANAGED_END,
      ""
    ].join("\n"));
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null);
    const result = await service.importPreviews([preview(source(id))], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(result.results[0]?.outcome).toBe("updated");
    expect(frontmatter.get(path)?.source_title).toBe("我的译名");
  });

  it("saves the sample with local-image switch off without any address on the Xiaohongshu image host", async () => {
    const { app, textFiles } = fakeApp();
    const settings = normalizeSettings({});
    const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
    const batch = await EvidenceImportService.forSample(app, settings)
      .importPreviews(previews, { template: "raw", localizeImages: false, generateWithAi: false });
    const content = textFiles.get(batch.results[0]!.path!)!;
    expect(content).not.toMatch(/https?:\/\//u);
  });

  it("saves the sample without remote images when the image folder cannot be made", async () => {
    const { app, textFiles } = fakeApp(true, "Evidence Inbox/Assets");
    const settings = normalizeSettings({});
    const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
    const batch = await EvidenceImportService.forSample(app, settings)
      .importPreviews(previews, { template: "raw", localizeImages: true, generateWithAi: false });
    const content = textFiles.get(batch.results[0]!.path!)!;
    expect(content).not.toMatch(/https?:\/\//u);
  });

  it("reads the sample link offline even through a normal import (the retry path)", async () => {
    const { app } = fakeApp();
    const http = new TitledPageHttp("不该被请求");
    const service = new EvidenceImportService(app, normalizeSettings({}), http, null);
    const previews = await service.preview([SAMPLE_URL]);
    expect(http.pageCalls).toBe(0);
    const item = previews[0]!;
    if (item.kind !== "success") throw new Error("sample retry failed");
    expect(item.source.sample).toBe(true);
    await service.importPreviews(previews, { template: "raw", localizeImages: true, generateWithAi: false });
    expect(http.binaryCalls).toBe(0);
  });

  it("previews the path a note is really saved under when an unrelated note has the title", async () => {
    const { app } = fakeApp();
    await app.vault.create("Evidence Inbox/小红书/周记.md", "我自己的周记");
    const service = new EvidenceImportService(app, normalizeSettings({}), new TitledPageHttp("周记"), null);
    const previews = await service.preview([
      "https://www.xiaohongshu.com/explore/67abc1230000000000000011",
      "https://www.xiaohongshu.com/explore/67abc1230000000000000012"
    ]);
    const planned = previews.map((item) => item.kind === "success" ? item.plannedPath : "");
    const batch = await service.importPreviews(previews, { template: "raw", localizeImages: false, generateWithAi: false });
    expect(batch.results.map((result) => result.path)).toEqual(planned);
    expect(planned).toEqual(["Evidence Inbox/小红书/周记-2.md", "Evidence Inbox/小红书/周记-3.md"]);
  });

  it("saves under the previewed name even when an earlier same-title post was unticked", async () => {
    const { app } = fakeApp();
    await app.vault.create("Evidence Inbox/小红书/周记.md", "我自己的周记");
    const service = new EvidenceImportService(app, normalizeSettings({}), new TitledPageHttp("周记"), null);
    const previews = await service.preview([
      "https://www.xiaohongshu.com/explore/67abc1230000000000000021",
      "https://www.xiaohongshu.com/explore/67abc1230000000000000022"
    ]);
    const second = previews[1]!;
    if (second.kind !== "success") throw new Error("preview failed");
    const batch = await service.importPreviews([second], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(batch.results[0]?.path).toBe(second.plannedPath);
  });

  it("still saves a note when its title and the first hundred numbered names are taken", async () => {
    const { app } = fakeApp();
    await app.vault.create("Evidence Inbox/小红书/周记.md", "x");
    for (let n = 2; n <= 100; n += 1) await app.vault.create(`Evidence Inbox/小红书/周记-${n}.md`, "x");
    const id = "67abc1230000000000000013";
    const value = source(id);
    value.title = "周记";
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null);
    const planned = await new EvidenceVaultWriter(app, normalizeSettings({})).plannedPath("周记", id);
    const batch = await service.importPreviews([preview(value)], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(batch.results[0]?.outcome).toBe("created");
    expect(batch.results[0]?.path).toBe(`Evidence Inbox/小红书/周记--${id}.md`);
    expect(planned).toBe(batch.results[0]?.path);
  });

  it("skips, and keeps the note, when its own notes quote the source markers in a code block", async () => {
    const { app, textFiles } = fakeApp();
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null);
    const first = await service.importPreviews([preview(source())], { template: "raw", localizeImages: false, generateWithAi: false });
    const path = first.results[0]!.path!;
    textFiles.set(path, textFiles.get(path)!.replace("## 我的笔记\n", `## 我的笔记\n\n\`\`\`\n${MANAGED_START}\n${MANAGED_END}\n\`\`\`\n`));
    const updated = source();
    updated.body = "刷新后的正文";
    const second = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
      .importPreviews([preview(updated)], { template: "raw", localizeImages: false, generateWithAi: false });
    // As in 0.5.0: a second pair anywhere in the note skips the refresh and leaves the note as it is.
    expect(second.results[0]?.outcome).toBe("skipped");
    expect(textFiles.get(path)).not.toContain("刷新后的正文");
    expect(textFiles.get(path)).toContain(`\`\`\`\n${MANAGED_START}\n${MANAGED_END}\n\`\`\``);
  });

  it("keeps full timestamps when refreshing a note saved with them", async () => {
    const { app, frontmatter } = fakeApp();
    const id = "67abc1230000000012345679";
    const path = `Evidence Inbox/小红书/旧笔记--${id}.md`;
    await app.vault.create(path, [
      "---",
      `evidence_source_id: "${id}"`,
      'captured_at: "2026-08-25T00:00:00.000Z"',
      'published_at: "2026-12-07T08:45:10.125Z"',
      "---",
      "",
      MANAGED_START,
      "旧正文",
      MANAGED_END,
      ""
    ].join("\n"));
    const value = source(id);
    value.publishedAt = "2026-12-07T08:45:10.125Z";
    value.capturedAt = "2026-12-10T03:04:05.678Z";
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null);
    await service.importPreviews([preview(value)], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(frontmatter.get(path)?.published_at).toBe("2026-12-07T08:45:10.125Z");
    expect(frontmatter.get(path)?.captured_at).toBe("2026-12-10T03:04:05.678Z");
  });

  it("gives a local agent time for slow models and asks agy to delete its saved conversation", async () => {
    const { app } = fakeApp();
    const settings = normalizeSettings({ aiEnabled: true, ai: { provider: "antigravity", model: "gemini-4-neon-xhigh" } });
    const ai = fakeAi(() => JSON.stringify({ insight: "洞察", claims: [], nextAction: "下一步" }));
    await new EvidenceImportService(app, settings, new FakeHttp(), ai).importPreviews(
      [preview(source("67abc1230000000077777770"))],
      { template: "creator", localizeImages: false, generateWithAi: true }
    );
    expect(ai.calls[0]?.timeoutMs).toBeGreaterThanOrEqual(5 * 60 * 1000);
    expect(ai.calls[0]?.cleanupConversation).toBe(true);
  });
});

/** Answers with a fixed page for every request. */
class FixedPageHttp extends FakeHttp {
  constructor(private readonly html: string) { super(); }
  override async getText(): Promise<HttpTextResponse> {
    return { status: 200, headers: { "content-type": "text/html" }, text: this.html };
  }
}

describe("0.5.0 regressions, second review", () => {
  const samplePicture = "Evidence Inbox/Assets/000000000000000000000001-01.png";
  const runSample = async (app: App, options: { localizeImages?: boolean } = {}) => {
    const settings = normalizeSettings({});
    const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
    return EvidenceImportService.forSample(app, settings)
      .importPreviews(previews, { template: "raw", localizeImages: options.localizeImages ?? true, generateWithAi: false });
  };

  it("never replaces a file that appears at the sample path while the picture is drawn", async () => {
    const { app, binaryFiles } = fakeApp();
    const theirs = new Uint8Array([1, 2, 3]).buffer;
    const racing: HttpGateway = {
      getText: () => Promise.reject(new Error("unused")),
      postJson: () => Promise.reject(new Error("unused")),
      getBinary: async (url: string) => {
        if (url === SAMPLE_IMAGE_URLS[0]) await app.vault.createBinary(samplePicture, theirs);
        return new SampleHttpGateway().getBinary(url);
      }
    };
    await new MediaDownloader(app, racing, "Evidence Inbox/Assets", undefined, true)
      .localize(SAMPLE_NOTE_ID, SAMPLE_IMAGE_URLS.map((remoteUrl) => ({ remoteUrl })));
    expect(binaryFiles.get(samplePicture)).toBe(theirs);
  });

  it("does not take an unrelated JPG for the sample's picture", async () => {
    const { app, textFiles } = fakeApp();
    await app.vault.createFolder("Evidence Inbox");
    await app.vault.createFolder("Evidence Inbox/Assets");
    await app.vault.createBinary("Evidence Inbox/Assets/000000000000000000000001-01.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0]).buffer);
    const batch = await runSample(app);
    const content = textFiles.get(batch.results[0]!.path!)!;
    expect(content).not.toContain("-01.jpg");
    expect(content).toContain("![[Evidence Inbox/Assets/000000000000000000000001-01.png]]");
  });

  it("does not embed an unrelated PNG already at the sample path, and leaves it alone", async () => {
    const { app, textFiles, binaryFiles } = fakeApp();
    await app.vault.createFolder("Evidence Inbox");
    await app.vault.createFolder("Evidence Inbox/Assets");
    const mine = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]).buffer;
    await app.vault.createBinary(samplePicture, mine);
    const batch = await runSample(app);
    expect(binaryFiles.get(samplePicture)).toBe(mine);
    expect(textFiles.get(batch.results[0]!.path!)).not.toContain(`![[${samplePicture}]]`);
  });

  it("embeds the sample's own picture again on a second try", async () => {
    const { app, textFiles } = fakeApp();
    await runSample(app);
    const second = await runSample(app);
    expect(textFiles.get(second.results[0]!.path!)).toContain(`![[${samplePicture}]]`);
  });

  it("does not report a folder at the sample path as a saved picture", async () => {
    const { app, textFiles } = fakeApp();
    await app.vault.createFolder("Evidence Inbox");
    await app.vault.createFolder("Evidence Inbox/Assets");
    await app.vault.createFolder(samplePicture);
    const batch = await runSample(app);
    expect(batch.results[0]?.outcome).toBe("partial");
    expect(textFiles.get(batch.results[0]!.path!)).not.toContain(`![[${samplePicture}]]`);
  });

  it("does not take an unrelated JPG for the sample's picture when refreshing with local images off", async () => {
    const { app, textFiles } = fakeApp();
    const first = await runSample(app);
    await app.vault.createBinary("Evidence Inbox/Assets/000000000000000000000001-02.jpg", new Uint8Array([0xff, 0xd8, 0xff, 0]).buffer);
    const second = await runSample(app, { localizeImages: false });
    const content = textFiles.get(second.results[0]!.path!)!;
    expect(second.results[0]!.path).toBe(first.results[0]!.path);
    expect(content).toContain(`![[${samplePicture}]]`);
    expect(content).not.toContain("-02.jpg");
  });

  it("drops the made-up source_url when an older sample note is refreshed", async () => {
    const { app, frontmatter } = fakeApp();
    const path = "Evidence Inbox/小红书/示例.md";
    await app.vault.create(path, ["---", `source_url: "${SAMPLE_URL}"`, `evidence_source_id: "${SAMPLE_NOTE_ID}"`, "---", "", MANAGED_START, "旧", MANAGED_END, ""].join("\n"));
    await runSample(app);
    expect(frontmatter.get(path)).not.toHaveProperty("source_url");
  });

  it("never sends a pasted sample link to AI", async () => {
    const { app } = fakeApp();
    const ai = fakeAi(() => JSON.stringify({ insight: "x", claims: [], nextAction: "y" }));
    const service = new EvidenceImportService(app, normalizeSettings({ aiEnabled: true, userContext: "我的目标" }), new FakeHttp(), ai);
    const previews = await service.preview([SAMPLE_URL]);
    await service.importPreviews(previews, { template: "research", localizeImages: true, generateWithAi: true });
    expect(ai.calls).toHaveLength(0);
  });

  it("keeps a source_title that is a list", async () => {
    const { app, frontmatter } = fakeApp();
    const id = "67abc1230000000012345671";
    const path = `Evidence Inbox/小红书/旧--${id}.md`;
    await app.vault.create(path, ["---", `evidence_source_id: "${id}"`, 'source_title: ["译名一", "译名二"]', "---", "", MANAGED_START, "旧", MANAGED_END, ""].join("\n"));
    await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
      .importPreviews([preview(source(id))], { template: "raw", localizeImages: false, generateWithAi: false });
    expect(frontmatter.get(path)?.source_title).toEqual(["译名一", "译名二"]);
  });

  it("never replaces a saved post with a deleted-post notice page", async () => {
    const { app, textFiles } = fakeApp();
    const id = "67abc1230000000012345672";
    const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
      .importPreviews([preview(source(id))], { template: "raw", localizeImages: false, generateWithAi: false });
    const path = first.results[0]!.path!;
    const before = textFiles.get(path);
    const notice = [
      "<html><head><title>该笔记已删除 - 小红书</title>",
      `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${id}">`,
      '<meta property="og:description" content="作者已删除这篇笔记">',
      "</head><body></body></html>"
    ].join("");
    const service = new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(notice), null);
    const previews = await service.preview([`https://www.xiaohongshu.com/explore/${id}`]);
    expect(previews[0]?.kind).toBe("failure");
    await service.importPreviews(previews, { template: "raw", localizeImages: false, generateWithAi: false });
    expect(textFiles.get(path)).toBe(before);
  });

  it("keeps preview names apart when two titles differ only in case", async () => {
    const { app } = fakeApp();
    class CaseHttp extends FakeHttp {
      override async getText(url = ""): Promise<HttpTextResponse> {
        const id = url.match(/[0-9a-f]{24}/)![0];
        const title = id.endsWith("31") ? "Case" : "case";
        return { status: 200, headers: {}, text: `<script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{"note":{"id":"${id}","title":"${title}","desc":"正文","user":{"nickname":"作者"}}}}}};</script>` };
      }
    }
    const previews = await new EvidenceImportService(app, normalizeSettings({}), new CaseHttp(), null).preview([
      "https://www.xiaohongshu.com/explore/67abc1230000000000000031",
      "https://www.xiaohongshu.com/explore/67abc1230000000000000032"
    ]);
    const planned = previews.map((item) => item.kind === "success" ? item.plannedPath.toLowerCase() : "");
    expect(planned[0]).not.toBe(planned[1]);
  });

  it("does not let a repeated link in one batch take a file number", async () => {
    const { app } = fakeApp();
    const service = new EvidenceImportService(app, normalizeSettings({}), new TitledPageHttp("周记"), null);
    const previews = await service.preview([
      "https://www.xiaohongshu.com/explore/67abc1230000000000000041",
      "https://www.xiaohongshu.com/discovery/item/67abc1230000000000000041",
      "https://www.xiaohongshu.com/explore/67abc1230000000000000042"
    ]);
    const batch = await service.importPreviews(previews, { template: "raw", localizeImages: false, generateWithAi: false });
    expect(batch.results.map((result) => result.path).filter(Boolean)).toEqual(
      expect.arrayContaining(["Evidence Inbox/小红书/周记.md", "Evidence Inbox/小红书/周记-2.md"])
    );
    expect(previews[2]?.kind === "success" && previews[2].plannedPath).toBe("Evidence Inbox/小红书/周记-2.md");
  });
});

describe("0.5.0 regressions, third review", () => {
  const samplePicture = "Evidence Inbox/Assets/000000000000000000000001-01.png";
  const runSample = async (app: App, localizeImages = true) => {
    const settings = normalizeSettings({});
    const previews = await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]);
    return EvidenceImportService.forSample(app, settings)
      .importPreviews(previews, { template: "raw", localizeImages, generateWithAi: false });
  };
  /** A sample picture as 0.5.0 and 7b10461 drew it: a PNG without the sample's mark. */
  const oldPicture = () => Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)).buffer;

  for (const localizeImages of [true, false]) {
    it(`keeps the pictures an older version saved for the sample (local images ${localizeImages ? "on" : "off"})`, async () => {
      const { app, textFiles, binaryFiles } = fakeApp();
      const first = await runSample(app);
      const path = first.results[0]!.path!;
      for (const key of [...binaryFiles.keys()]) binaryFiles.set(key, oldPicture());
      const second = await runSample(app, localizeImages);
      expect(second.results[0]?.outcome).toBe("updated");
      expect(textFiles.get(path)).toContain(`![[${samplePicture}]]`);
      expect(textFiles.get(path)).toContain("![[Evidence Inbox/Assets/000000000000000000000001-02.png]]");
    });
  }

  it("refreshes the sample even when one picture cannot be read", async () => {
    const { app } = fakeApp();
    await runSample(app);
    const vault = app.vault as unknown as { readBinary: (file: { path: string }) => Promise<ArrayBuffer> };
    const read = vault.readBinary;
    vault.readBinary = async (file) => {
      if (file.path === samplePicture) throw new Error("EACCES: permission denied");
      return read(file);
    };
    for (const localizeImages of [true, false]) {
      const again = await runSample(app, localizeImages);
      expect(again.results[0]?.outcome).not.toBe("failed");
    }
  });

  const pageOnly = (id: string, title: string, description: string, extra = "") => [
    `<html><head><title>${title}</title>`,
    `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${id}">`,
    `<meta property="og:description" content="${description}">`,
    `</head><body>${extra}</body></html>`
  ].join("");

  for (const [name, html] of [
    ["a sign-in page", (id: string) => pageOnly(id, "请登录后继续浏览 - 小红书", "登录后即可查看完整笔记")],
    ["a missing-page notice", (id: string) => pageOnly(id, "小红书", "页面不存在，请检查链接后重试")],
    ["a deleted notice with an empty detail object", (id: string) => pageOnly(id, "该笔记已删除 - 小红书", "作者已删除这篇笔记",
      `<script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{}}}};</script>`)]
  ] as const) {
    it(`never replaces a saved post with ${name}`, async () => {
      const { app, textFiles } = fakeApp();
      const id = "67abc1230000000012345673";
      const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
        .importPreviews([preview(source(id))], { template: "raw", localizeImages: false, generateWithAi: false });
      const path = first.results[0]!.path!;
      const before = textFiles.get(path);
      const service = new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(html(id)), null);
      const previews = await service.preview([`https://www.xiaohongshu.com/explore/${id}`]);
      const batch = await service.importPreviews(previews, { template: "raw", localizeImages: false, generateWithAi: false });
      expect(textFiles.get(path)).toBe(before);
      expect(["skipped", "failed"]).toContain(batch.results[0]?.outcome);
    });
  }

  it("still creates a new note from a page that has only Open Graph data", async () => {
    const { app, textFiles } = fakeApp();
    const id = "67abc1230000000012345674";
    const service = new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(pageOnly(id, "周末去镰仓 - 小红书", "海边走了一圈")), null);
    const batch = await service.importPreviews(await service.preview([`https://www.xiaohongshu.com/explore/${id}`]), { template: "raw", localizeImages: false, generateWithAi: false });
    expect(batch.results[0]?.outcome).toBe("partial");
    expect(textFiles.get(batch.results[0]!.path!)).toContain("海边走了一圈");
  });

  it("keeps preview names apart when the file system folds the long s", async () => {
    const { app } = fakeApp();
    class FoldHttp extends FakeHttp {
      override async getText(url = ""): Promise<HttpTextResponse> {
        const id = url.match(/[0-9a-f]{24}/)![0];
        const title = id.endsWith("51") ? "study" : "\u017ftudy";
        return { status: 200, headers: {}, text: `<script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{"note":{"id":"${id}","title":"${title}","desc":"正文","user":{"nickname":"作者"}}}}}};</script>` };
      }
    }
    const previews = await new EvidenceImportService(app, normalizeSettings({}), new FoldHttp(), null).preview([
      "https://www.xiaohongshu.com/explore/67abc1230000000000000051",
      "https://www.xiaohongshu.com/explore/67abc1230000000000000052"
    ]);
    const planned = previews.map((item) => item.kind === "success" ? item.plannedPath.normalize("NFKC").toLowerCase() : "");
    expect(planned[0]).not.toBe(planned[1]);
  });
});

describe("0.5.0 regressions, fourth review", () => {
  it("never replaces a saved post with a page whose post data is only a skeleton", async () => {
    const { app, textFiles } = fakeApp();
    const id = "67abc1230000000012345675";
    const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
      .importPreviews([preview(source(id))], { template: "raw", localizeImages: false, generateWithAi: false });
    const path = first.results[0]!.path!;
    const before = textFiles.get(path);
    const html = [
      "<html><head><title>请登录后继续浏览 - 小红书</title>",
      `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${id}">`,
      '<meta property="og:description" content="登录后即可查看完整笔记">',
      `</head><body><div class="captcha"></div><script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"${id}":{"note":{"noteId":"${id}","title":"","desc":"","imageList":[],"user":{"userId":"","nickname":""}}}}}};</script></body></html>`
    ].join("");
    const service = new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(html), null);
    await service.importPreviews(await service.preview([`https://www.xiaohongshu.com/explore/${id}`]), { template: "raw", localizeImages: false, generateWithAi: false });
    expect(textFiles.get(path)).toBe(before);
  });

  it("marks a summary-only page for a saved note in the preview, before anything is imported", async () => {
    const { app } = fakeApp();
    const id = "67abc1230000000012345676";
    await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
      .importPreviews([preview(source(id))], { template: "raw", localizeImages: false, generateWithAi: false });
    const html = [
      "<html><head><title>周末去镰仓 - 小红书</title>",
      `<meta property="og:url" content="https://www.xiaohongshu.com/explore/${id}">`,
      '<meta property="og:description" content="海边走了一圈">',
      "</head><body></body></html>"
    ].join("");
    const previews = await new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(html), null)
      .preview([`https://www.xiaohongshu.com/explore/${id}`]);
    const item = previews[0]!;
    if (item.kind !== "success") throw new Error("preview failed");
    expect(item.summaryOnly).toBe(true);
  });

  it("does not take a PNG mentioned under my notes for the sample's picture", async () => {
    const { app, textFiles, binaryFiles } = fakeApp();
    const picture = "Evidence Inbox/Assets/000000000000000000000001-01.png";
    await app.vault.createFolder("Evidence Inbox");
    await app.vault.createFolder("Evidence Inbox/Assets");
    await app.vault.createBinary(picture, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7]).buffer);
    const settings = normalizeSettings({});
    const run = async (localizeImages: boolean) => EvidenceImportService.forSample(app, settings)
      .importPreviews(await EvidenceImportService.forSample(app, settings).preview([SAMPLE_URL]), { template: "raw", localizeImages, generateWithAi: false });
    const first = await run(true);
    const path = first.results[0]!.path!;
    textFiles.set(path, textFiles.get(path)!.replace("## 我的笔记\n", `## 我的笔记\n\n![[${picture}]]\n`));
    for (const localizeImages of [true, false]) {
      await run(localizeImages);
      const region = textFiles.get(path)!.split(USER_START)[0]!;
      expect(region).not.toContain(`![[${picture}]]`);
    }
    expect(binaryFiles.get(picture)!.byteLength).toBe(5);
  });
});

describe("0.5.0 regressions, sixth review", () => {
  const realPictures = [1, 2, 3].map((n) => ({ urlDefault: `https://sns-webpic-qc.xhscdn.com/202412071234/0a1b2c3d4e5f60718293a4b5c6d7e8f9/1040g2sg31b8kq7r${n}abc0g5p9dl0d4!nd_dft_wlteh_webp_3` }));
  const statePage = (id: string, note: Record<string, unknown>, head = "<title>小红书</title>", body = "") => [
    `<html><head>${head}<meta property="og:url" content="https://www.xiaohongshu.com/explore/${id}"></head><body>${body}`,
    `<script>window.__INITIAL_STATE__=${JSON.stringify({ note: { noteDetailMap: { [id]: { note } } } })};</script>`,
    "</body></html>"
  ].join("");
  const archive = async (app: App, id: string) => {
    const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(), null)
      .importPreviews([preview(source(id, true))], { template: "raw", localizeImages: true, generateWithAi: false });
    return first.results[0]!.path!;
  };

  for (const [name, note, head, body] of [
    ["a sign-in page with a video string", { noteId: "ID", title: "", desc: "", type: "video", video: { media: { video: { bizId: "0", codec: "h264" } } } },
      '<title>请登录后继续浏览 - 小红书</title><meta property="og:description" content="登录后即可查看完整笔记">', '<div class="captcha"></div>'],
    ["a deleted page with a placeholder picture", { noteId: "ID", title: "该笔记已删除", desc: "作者已删除这篇笔记", imageList: [{ urlDefault: "https://fe-static.xhscdn.com/deleted.png" }] },
      "<title>该笔记已删除 - 小红书</title>", ""],
    ["a skeleton with a real-looking picture and no words", { noteId: "ID", title: "", desc: "", imageList: realPictures.slice(0, 1) },
      '<title>小红书</title><meta property="og:description" content="发现更多精彩内容">', ""],
    ["a skeleton with a status-only video", { noteId: "ID", type: "video", video: { status: "deleted" } }, "<title>小红书</title>", ""]
  ] as const) {
    it(`never replaces saved text or pictures with ${name}`, async () => {
      const { app, textFiles, binaryFiles } = fakeApp();
      const id = "67abc1230000000012345677";
      const path = await archive(app, id);
      const before = textFiles.get(path);
      const pictures = new Map(binaryFiles);
      const html = statePage(id, { ...note, noteId: id }, head, body);
      const service = new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(html), null);
      await service.importPreviews(await service.preview([`https://www.xiaohongshu.com/explore/${id}`]), { template: "raw", localizeImages: true, generateWithAi: false });
      expect(textFiles.get(path)).toBe(before);
      expect(new Map(binaryFiles)).toEqual(pictures);
    });
  }

  it("saves every picture and the author of a picture-only post, and keeps them on refresh", async () => {
    const { app, textFiles } = fakeApp();
    const id = "67abc1230000000012345678";
    const html = statePage(id, { noteId: id, title: "", desc: "", imageList: realPictures, user: { nickname: "摄影的人" }, time: 1764979200000, type: "normal" });
    const service = new EvidenceImportService(app, normalizeSettings({}), new FixedPageHttp(html), null);
    const first = await service.importPreviews(await service.preview([`https://www.xiaohongshu.com/explore/${id}`]), { template: "raw", localizeImages: true, generateWithAi: false });
    const path = first.results[0]!.path!;
    const content = textFiles.get(path)!;
    for (const n of [1, 2, 3]) expect(content).toContain(`${id}-0${n}.`);
    expect(content).toContain("摄影的人");
    const again = await service.importPreviews(await service.preview([`https://www.xiaohongshu.com/explore/${id}`]), { template: "raw", localizeImages: true, generateWithAi: false });
    expect(again.results[0]?.outcome).not.toBe("failed");
    for (const n of [1, 2, 3]) expect(textFiles.get(path)).toContain(`${id}-0${n}.`);
  });
});

describe("archive refresh safeguards", () => {
  const id = "67abc1230000000012345680";
  const options = { template: "raw" as const, localizeImages: true, generateWithAi: false };
  const imagePath = `Evidence Inbox/Assets/${id}-01.png`;

  for (const [name, title, desc, errorCode, container = "", content = ""] of [
    ["a visible error page with fallback text", "原始标题", "", 0, "error-page", "页面不存在，请检查链接后重试"],
    ["a captcha with fallback text", "原始标题", "", 0, "captcha-container", "请完成验证后刷新页面"],
    ["a verification page", "安全验证", "请登录后重试（错误码 300012）", 300012],
    ["a nonzero page error", "原始标题", "暂时无法获取，请稍后再试", "300012"],
    ["a challenge title", "安全验证", "请登录后重试（错误码 300012）", 0],
    ["a sign-in retry notice", "原始标题", "请登录后重试（错误码 300012）", 0],
    ["a numeric description", "原始标题", 0, 0]
  ] as const) {
    it(`protects the archive from ${name}`, async () => {
      const { app, textFiles, binaryFiles, frontmatter } = fakeApp();
      const item = preview(source(id, true));
      const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp())
        .importPreviews([item], options);
      const path = first.results[0]!.path!;
      const before = textFiles.get(path);
      expect(before).toContain(imagePath);
      const metadata = structuredClone(frontmatter.get(path));
      const note = { id, title, desc, content };
      const state = { errorCode, note: { noteDetailMap: { [id]: { note } } } };
      const http = new FixedPageHttp(`<title>${title}</title><div class="${container}"></div><script>window.__INITIAL_STATE__=${JSON.stringify(state)};</script>`);
      const service = new EvidenceImportService(app, normalizeSettings({}), http);
      const batch = await service.importPreviews(await service.preview([item.inputUrl]), options);
      expect(["skipped", "failed"]).toContain(batch.results[0]?.outcome);
      expect(textFiles.get(path)).toBe(before);
      expect(frontmatter.get(path)).toEqual(metadata);
      expect(binaryFiles.has(imagePath)).toBe(true);
      expect(http.binaryCalls).toBe(0);
    });
  }

  it("protects the archive from an error page whose class has no quotes", async () => {
    const { app, textFiles } = fakeApp();
    const item = preview(source(id, true));
    const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp()).importPreviews([item], options);
    const before = textFiles.get(first.results[0]!.path!);
    const state = { errorCode: 0, note: { noteDetailMap: { [id]: { note: { id, title: "原始标题", desc: "", content: "页面不存在，请检查链接后重试" } } } } };
    const http = new FixedPageHttp(`<title>原始标题</title><div class=error-page>页面不存在</div><script>window.__INITIAL_STATE__=${JSON.stringify(state)};</script>`);
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    await service.importPreviews(await service.preview([item.inputUrl]), options);
    expect(textFiles.get(first.results[0]!.path!)).toBe(before);
  });

  it("still updates a post whose page carries a captcha box in a hidden parent", async () => {
    const { app, textFiles } = fakeApp();
    const item = preview(source(id, true));
    const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp()).importPreviews([item], options);
    const note = { id, title: "原始标题", desc: "作者后来补充的新内容，写了三个步骤。" };
    const state = { errorCode: 0, note: { noteDetailMap: { [id]: { note } } } };
    const http = new FixedPageHttp(`<title>原始标题</title><div hidden><div class="captcha-container"></div></div><script>window.__INITIAL_STATE__=${JSON.stringify(state)};</script>`);
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    await service.importPreviews(await service.preview([item.inputUrl]), options);
    expect(textFiles.get(first.results[0]!.path!)).toContain("作者后来补充的新内容");
  });

  it("rejects a platform error before saving a first post from fallback text", async () => {
    const { app, frontmatter } = fakeApp();
    const note = { id, title: "原始标题", desc: "", content: "请登录后重试（错误码 300012）" };
    const state = { errorCode: 300012, note: { noteDetailMap: { [id]: { note } } } };
    const http = new FixedPageHttp(`<script>window.__INITIAL_STATE__=${JSON.stringify(state)};</script>`);
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    const previews = await service.preview([source(id).canonicalUrl]);
    const batch = await service.importPreviews(previews, options);
    expect(batch.results[0]?.outcome).toBe("failed");
    expect(previews[0]?.kind).toBe("failure");
    expect([...frontmatter.values()].some((fields) => fields.evidence_source_id === id)).toBe(false);
  });

  it("keeps the remote link when a collision copy is gone and downloads are off", async () => {
    const { app, binaryFiles, textFiles } = fakeApp();
    const mine = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 99]).buffer;
    await app.vault.createBinary(imagePath, mine);
    const http = new FakeHttp();
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    const item = preview(source(id, true));
    const first = await service.importPreviews([item], options);
    const path = first.results[0]!.path!;
    const copy = `Evidence Inbox/Assets/${id}-01-2.png`;
    expect(textFiles.get(path)).toContain(`![[${copy}]]`);
    await app.vault.delete(app.vault.getAbstractFileByPath(copy)!);
    await service.importPreviews([item], { ...options, localizeImages: false });
    expect(textFiles.get(path)).not.toContain(`![[${imagePath}]]`);
    expect(textFiles.get(path)).toContain(`![图片 1](<${item.source.images[0]!.remoteUrl}>)`);
    expect(binaryFiles.get(imagePath)).toBe(mine);
    expect(http.binaryCalls).toBe(1);
  });

  it("downloads again and reuses identical bytes on refresh", async () => {
    const { app, binaryFiles } = fakeApp();
    const http = new FakeHttp();
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    const item = preview(source(id, true));
    await service.importPreviews([item], options);
    const original = binaryFiles.get(imagePath);
    const refreshed = await service.importPreviews([item], options);
    expect(http.binaryCalls).toBe(2);
    expect(binaryFiles.get(imagePath)).toBe(original);
    expect(binaryFiles.size).toBe(1);
    expect(refreshed.results[0]).toMatchObject({ outcome: "updated", warnings: [] });
  });

  it.each(["png", "webp"])("keeps the old picture and reports a replacement at the same index (%s)", async (extension) => {
    const { app, binaryFiles, textFiles } = fakeApp();
    const http = new FakeHttp();
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    const item = preview(source(id, true));
    const first = await service.importPreviews([item], options);
    const path = first.results[0]!.path!;
    const original = binaryFiles.get(imagePath);
    const changed = extension === "png"
      ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 1]).buffer
      : new TextEncoder().encode("RIFF0000WEBP").buffer;
    http.getBinary = async () => ({ status: 200, headers: { "content-type": `image/${extension}` }, arrayBuffer: changed });
    const refreshed = await service.importPreviews([item], options);
    const next = `Evidence Inbox/Assets/${id}-01-2.${extension}`;
    expect(refreshed.results[0]).toMatchObject({ outcome: "updated", warnings: [`下载图片与本地图片不同，旧图保留在 ${imagePath}`] });
    expect(binaryFiles.get(imagePath)).toBe(original);
    expect(binaryFiles.get(next)).toEqual(changed);
    expect(textFiles.get(path)).toContain(`![[${next}]]`);
    expect(textFiles.get(path)).not.toContain(`![[${imagePath}]]`);
    for (const localizeImages of [true, false]) {
      const again = await service.importPreviews([item], { ...options, localizeImages });
      expect(again.results[0]?.warnings).toEqual([]);
      expect(textFiles.get(path)).toContain(`![[${next}]]`);
      expect(binaryFiles.size).toBe(2);
    }
  });

  it("skips orphaned image names when reimporting a deleted note", async () => {
    const { app, binaryFiles, textFiles } = fakeApp();
    const http = new FakeHttp();
    const old = (await http.getBinary()).arrayBuffer;
    await app.vault.createBinary(imagePath, old);
    await app.vault.createBinary(`Evidence Inbox/Assets/${id}-01-2.png`, old);
    const service = new EvidenceImportService(app, normalizeSettings({}), http);
    const batch = await service.importPreviews([preview(source(id, true))], options);
    expect(batch.results[0]).toMatchObject({ outcome: "created", warnings: [] });
    expect(binaryFiles.get(imagePath)).toBe(old);
    expect(textFiles.get(batch.results[0]!.path!)).toContain(`![[Evidence Inbox/Assets/${id}-01-3.png]]`);
  });

  it("preserves an annotated real attachment on refresh", async () => {
    const { app, textFiles, binaryFiles } = fakeApp();
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp());
    const first = await service.importPreviews([preview(source(id, true))], options);
    const annotated = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 42]).buffer;
    binaryFiles.set(imagePath, annotated);
    const batch = await service.importPreviews([preview({ ...source(id, true), body: "更新正文" })], options);
    const warnings = batch.results[0]!.warnings;
    expect.soft(new Strings("en").joinWarnings(warnings)).toBe(`The downloaded image differs from the local copy. The previous image is still at ${imagePath}.`);
    expect.soft(new Strings("ja").joinWarnings(warnings)).toBe(`ダウンロードした画像は保存済みの画像と異なります。以前の画像は ${imagePath} に残っています。`);
    expect(binaryFiles.get(imagePath)).toBe(annotated);
    const content = textFiles.get(first.results[0]!.path!);
    expect(content).toContain("更新正文");
    expect(content).toContain(`![[Evidence Inbox/Assets/${id}-01-2.png]]`);
  });

  it("keeps a competing PNG created at sample createBinary entry", async () => {
    const { app, binaryFiles } = fakeApp();
    const path = `Evidence Inbox/Assets/${SAMPLE_NOTE_ID}-01.png`;
    const competing = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 42]).buffer;
    const create = app.vault.createBinary.bind(app.vault);
    app.vault.createBinary = async (target, data) => {
      if (target === path) await create(target, competing);
      return create(target, data);
    };
    const service = EvidenceImportService.forSample(app, normalizeSettings({}));
    await service.importPreviews(await service.preview([SAMPLE_URL]), options);
    expect(binaryFiles.get(path)).toBe(competing);
  });

  it("retains the previous ISO publication time when the page omits it", async () => {
    const { app, frontmatter } = fakeApp();
    const path = "Evidence Inbox/小红书/旧笔记.md";
    const iso = "2026-12-07T08:45:10.125Z";
    await app.vault.create(path, ["---", `evidence_source_id: "${id}"`, `published_at: "${iso}"`, "---", "", MANAGED_START, "旧", MANAGED_END].join("\n"));
    const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp());
    const result = await service.importPreviews([preview(source(id))], options);
    expect(result.results[0]?.outcome).toBe("updated");
    expect(frontmatter.get(path)?.published_at).toBe(iso);
  });
});

it("does not overwrite or embed an unrelated file at a real image path", async () => {
  const { app, binaryFiles, textFiles } = fakeApp();
  const post = source("67abc1230000000012345681", true);
  const path = `Evidence Inbox/Assets/${post.sourceId}-01.png`;
  const mine = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 99]).buffer;
  await app.vault.createBinary(path, mine);
  const service = new EvidenceImportService(app, normalizeSettings({}), new FakeHttp());
  const batch = await service.importPreviews([preview(post)], { template: "raw", localizeImages: true, generateWithAi: false });
  expect(batch.results[0]).toMatchObject({ outcome: "created", warnings: [] });
  expect(textFiles.get(batch.results[0]!.path!)).toContain(`![[Evidence Inbox/Assets/${post.sourceId}-01-2.png]]`);
  expect(new Uint8Array(binaryFiles.get(path)!)).toEqual(new Uint8Array(mine));
  expect(textFiles.get(batch.results[0]!.path!)).not.toContain(`![[${path}]]`);
});

it("keeps a referenced annotation when a real image request fails on refresh", async () => {
  const { app, binaryFiles, textFiles, frontmatter } = fakeApp();
  const post = source("67abc1230000000012345682", true);
  const options = { template: "raw" as const, localizeImages: true, generateWithAi: false };
  const first = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp()).importPreviews([preview(post)], options);
  const path = `Evidence Inbox/Assets/${post.sourceId}-01.png`;
  const mine = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 42]).buffer;
  binaryFiles.set(path, mine);
  const batch = await new EvidenceImportService(app, normalizeSettings({}), new FakeHttp(true)).importPreviews([preview(post)], options);
  expect(binaryFiles.get(path)).toBe(mine);
  const note = first.results[0]!.path!;
  expect(textFiles.get(note)).toContain(`![[${path}]]`);
  expect.soft(batch.results[0]?.outcome).toBe("partial");
  expect.soft(frontmatter.get(note)?.media_status).toBe("partial");
  expect.soft(textFiles.get(note)).toContain("当前显示的是本地旧图");
  expect(textFiles.get(note)).not.toContain("暂时显示小红书上的原图");
  expect.soft(textFiles.get(batch.reportPath ?? "")).toContain("network image failure");
  const warnings = batch.results[0]!.warnings;
  expect.soft(new Strings("en").joinWarnings(warnings)).toContain("Showing the previous local copy");
  expect.soft(new Strings("ja").joinWarnings(warnings)).toContain("保存済みの画像を表示しています");
});

describe("archive integrity", () => {
  const id = "67abc1230000000012345690";
  const url = `https://www.xiaohongshu.com/explore/${id}`;
  const off = { template: "raw" as const, localizeImages: false, generateWithAi: false };
  const on = { ...off, localizeImages: true };
  const statePage = (note: Record<string, unknown>, head = "", body = "") =>
    `<html><head>${head}</head><body>${body}<script>window.__INITIAL_STATE__=${JSON.stringify({ errorCode: 0, note: { noteDetailMap: { [id]: { note: { id, title: "合成帖", ...note } } } } })};</script></body></html>`;
  const picture = (name: string) => ({ urlDefault: `https://sns-webpic-qc.xhscdn.com/${name}.png` });
  class NamedPictures extends FakeHttp {
    fail = new Set<string>();
    constructor(public html: string) { super(); }
    override async getText(): Promise<HttpTextResponse> { return { status: 200, headers: { "content-type": "text/html" }, text: this.html }; }
    override async getBinary(address = ""): Promise<HttpBinaryResponse> {
      const name = address.split("/").pop()!.replace(".png", "");
      if (this.fail.has(name)) throw new Error("network image failure");
      return { status: 200, headers: { "content-type": "image/png" }, arrayBuffer: new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new TextEncoder().encode(name)]).buffer };
    }
  }
  const setup = () => {
    const vault = fakeApp();
    const http = new NamedPictures("");
    const run = async (html: string, options: typeof off = off, settings: Record<string, unknown> = {}) => {
      http.html = html;
      const service = new EvidenceImportService(vault.app, normalizeSettings(settings), http);
      const batch = await service.importPreviews(await service.preview([url]), options);
      return batch.results[0]!;
    };
    const path = () => [...vault.textFiles.keys()].find((key) => key.startsWith("Evidence Inbox/小红书/"))!;
    return { ...vault, http, run, path, text: () => vault.textFiles.get(path())!, fields: () => vault.frontmatter.get(path())! };
  };

  it("keeps handwriting between two markers quoted as inline code", async () => {
    const x = setup();
    await x.run(statePage({ desc: "正文一" }));
    const front = x.text().match(/^---\n[\s\S]*?\n---/)![0];
    const mine = `${front}\n\n起点是 \`${MANAGED_START}\`\n这是我自己写的说明。\n终点是 \`${MANAGED_END}\`\n`;
    x.textFiles.set(x.path(), mine);
    expect((await x.run(statePage({ desc: "正文二" }))).outcome).toBe("skipped");
    expect(x.text()).toBe(mine);
  });

  it.each([
    ["页面不存在，请检查链接后重试", "error-page"],
    ["页面不存在，请检查链接后重试", ""],
    ["当前笔记暂时无法展示，去首页看看吧", "error-page"],
    ["请登录后查看完整内容，或打开小红书App", ""],
    ["请完成验证后刷新页面", "captcha-container"]
  ])("never saves the notice %s over a post (%s)", async (notice, container) => {
    const x = setup();
    await x.run(statePage({ desc: "真正的正文", imageList: [picture("a")] }), on);
    const before = x.text();
    const result = await x.run(statePage({ desc: notice }, "", `<div class="${container}"></div>`), on);
    expect(["skipped", "failed"]).toContain(result.outcome);
    expect(x.text()).toBe(before);
  });

  it("still updates a short real post that mentions signing in beside an unused error box", async () => {
    const x = setup();
    await x.run(statePage({ desc: "旧正文" }));
    expect((await x.run(statePage({ desc: "登录后我终于找到了这家店" }, "", '<div class="error-page"></div>'))).outcome).toBe("updated");
  });

  it("still updates a real post beside a visible unused captcha box", async () => {
    const x = setup();
    await x.run(statePage({ desc: "旧正文" }));
    const desc = "页面不存在怎么办？我试了三个办法：先清缓存，再换网络，最后重新登录，第三步才成功，下面写下每一步花的时间和要留意的地方，给遇到同样问题的人参考。";
    expect((await x.run(statePage({ desc }, "", '<div class="captcha-container"></div>'))).outcome).toBe("updated");
    expect(x.text()).toContain("第三步才成功");
  });

  it("does not write one post into another's note when a sync swaps the file first", async () => {
    const x = setup();
    await x.run(statePage({ desc: "A 正文" }));
    const other = x.text().replaceAll(id, "67abc1230000000012345691").replace("A 正文", "B 正文");
    x.setProcessInterleave(() => other);
    const result = await x.run(statePage({ desc: "A 新正文" }));
    expect(result.outcome).toBe("skipped");
    expect(x.text()).toBe(other);
  });

  it("leaves the properties of another post alone when the swap lands between the two writes", async () => {
    const x = setup();
    await x.run(statePage({ desc: "A 正文" }));
    const process = x.app.fileManager.processFrontMatter.bind(x.app.fileManager);
    const other = { evidence_source_id: "67abc1230000000012345691", source_author: "B 作者" };
    x.app.fileManager.processFrontMatter = async (file, change) => {
      x.frontmatter.set(file.path, { ...other });
      await process(file, change);
    };
    expect((await x.run(statePage({ desc: "A 新正文" }))).outcome).toBe("skipped");
    expect(x.fields()).toEqual(other);
  });

  it.each([
    ["CRLF", (note: string) => note.replace(/\n/g, "\r\n")],
    ["an unquoted ID", (note: string) => note.replace(`"${id}"`, id)],
    ["a comment after the ID", (note: string) => note.replace(`"${id}"`, `'${id}' # 编号`)]
  ])("still refreshes a note saved with %s", async (_name, change) => {
    const x = setup();
    await x.run(statePage({ desc: "旧正文" }));
    x.textFiles.set(x.path(), change(x.text()));
    expect((await x.run(statePage({ desc: "新正文" }))).outcome).toBe("updated");
    expect(x.text()).toContain("新正文");
  });

  it("keeps every saved picture and says so when the number of pictures changed and downloads are off", async () => {
    const x = setup();
    await x.run(statePage({ desc: "两张", imageList: [picture("AAA"), picture("BBB")] }), on);
    const result = await x.run(statePage({ desc: "只剩第二张", imageList: [picture("BBB")] }));
    expect(result.outcome).toBe("partial");
    expect(result.warnings.join()).toContain("上次存的 2 张");
    expect(x.text()).toContain("只剩第二张");
    for (const n of [1, 2]) expect(x.text()).toContain(`![[Evidence Inbox/Assets/${id}-0${n}.png]]`);
    expect(x.fields().media_status).toBe("partial");
  });

  it("keeps the saved pictures when the page has none this time", async () => {
    const x = setup();
    await x.run(statePage({ desc: "一张", imageList: [picture("AAA")] }), on);
    expect((await x.run(statePage({ desc: "没图了" }), on)).outcome).toBe("partial");
    expect(x.text()).toContain(`![[Evidence Inbox/Assets/${id}-01.png]]`);
  });

  it("does not pair a failed picture with an old one after the number changed", async () => {
    const x = setup();
    await x.run(statePage({ desc: "两张", imageList: [picture("AAA"), picture("BBB")] }), on);
    x.http.fail.add("BBB");
    const result = await x.run(statePage({ desc: "只剩第二张", imageList: [picture("BBB")] }), on);
    expect(result.outcome).toBe("partial");
    for (const n of [1, 2]) expect(x.text()).toContain(`![[Evidence Inbox/Assets/${id}-0${n}.png]]`);
  });

  it("downloads the right picture after the author removed the first one", async () => {
    const x = setup();
    await x.run(statePage({ desc: "两张", imageList: [picture("AAA"), picture("BBB")] }), on);
    expect((await x.run(statePage({ desc: "只剩第二张", imageList: [picture("BBB")] }), on)).outcome).toBe("updated");
    const shown = [...x.text().matchAll(/!\[\[([^\]]+)\]\]/g)].map((match) => new TextDecoder().decode(x.binaryFiles.get(match[1]!)!.slice(4)));
    expect(shown).toEqual(["BBB"]);
    expect(x.fields().media_status).toBe("complete");
  });

  it("keeps the saved pictures after the image folder setting changed", async () => {
    const x = setup();
    const note = statePage({ desc: "一张", imageList: [picture("AAA")] });
    await x.run(note, on);
    await x.run(note, off, { mediaFolder: "Elsewhere" });
    expect(x.text()).toContain(`![[Evidence Inbox/Assets/${id}-01.png]]`);
  });

  it.each(["截短的摘要…", "请登录后继续浏览"])("marks a post known only by its title and the summary %s as partial", async (summary) => {
    const x = setup();
    const result = await x.run(statePage({ desc: "" }, `<meta property="og:description" content="${summary}">`));
    expect(result.outcome).toBe("partial");
    expect(result.warnings.join()).toContain("正文");
    expect(x.text()).toContain('capture_status: "partial"');
    if (summary.startsWith("请登录")) expect(x.text()).not.toContain(summary);
  });

  it("keeps highlights and block IDs on text the post still has", async () => {
    const x = setup();
    await x.run(statePage({ desc: "第一句[注]\n第二句\n第三句" }));
    x.textFiles.set(x.path(), x.text().replace("第一句", "==第一句==").replace("第二句", "第二句 ^key").replace("第三句", "**第三**句"));
    const result = await x.run(statePage({ desc: "新开头\n第一句[注]\n第二句\n第三句" }));
    expect(result.outcome).toBe("updated");
    expect(x.text()).toContain("新开头\n==第一句==\\[注\\]\n第二句 ^key\n**第三**句");
    expect(x.text()).not.toContain("刷新前的来源区");
  });

  it("keeps the old source text below the region when marked text is gone from the post", async () => {
    const x = setup();
    await x.run(statePage({ desc: "价格 3000\n第二句" }));
    x.textFiles.set(x.path(), x.text().replace("价格 3000", "==价格 3000== ^price").replace("第二句", "第二句 ^key"));
    const result = await x.run(statePage({ desc: "价格 5000\n第二句" }));
    expect(result.outcome).toBe("updated");
    expect(result.warnings.join()).toContain("刷新前的来源区");
    const [region, after] = x.text().split(MANAGED_END) as [string, string];
    expect(region).toContain("价格 5000\n第二句 ^key");
    expect(region).not.toContain("价格 3000");
    expect(after).toContain("==价格 3000== ^price");
    expect(after.match(/\^key/g)).toBeNull();
    const again = await x.run(statePage({ desc: "价格 5000\n第二句" }));
    expect(again.warnings.join()).not.toContain("刷新前的来源区");
    expect(x.text().match(/刷新前的来源区/g)).toHaveLength(1);
  });

  it("adds nothing when a changed post was never marked", async () => {
    const x = setup();
    await x.run(statePage({ desc: "旧正文 [a](b) `c` a^b", imageList: [picture("AAA")] }));
    await x.run(statePage({ desc: "新正文", imageList: [picture("AAA")] }));
    expect(x.text()).not.toContain("刷新前的来源区");
    expect(x.text()).not.toContain("旧正文");
  });

  it("drops share parameters from links inside the post, its title and what AI is sent", async () => {
    const shared = `${url}?xsec_token=DEMOTOKEN%3D&xsec_source=pc_share`;
    const encoded = `https://example.com/go?to=${encodeURIComponent(shared)}&page=2`;
    const vault = fakeApp();
    const ai = fakeAi(() => "{}");
    const settings = normalizeSettings({ aiEnabled: true, ai: { provider: "openai", model: "demo" } });
    const html = statePage({ title: `看 ${shared}`, desc: `参考 ${shared}，还有 xhslink.com/a/abc?xsec_token=DEMOTOKEN 和 ${encoded}\n普通链接 https://example.com/a?key=1&b=2` });
    const service = new EvidenceImportService(vault.app, settings, new NamedPictures(html), ai);
    await service.importPreviews(await service.preview([url]), { template: "research", localizeImages: false, generateWithAi: true });
    const saved = [...vault.textFiles].flat().join("\n");
    expect(ai.calls).toHaveLength(1);
    for (const text of [saved, JSON.stringify(ai.calls)]) {
      expect(text).not.toContain("DEMOTOKEN");
      expect(text).toContain("https://example.com/a?key=1&b=2");
      expect(text).toContain("page=2");
    }
    expect(saved).toContain(`参考 ${url}，还有`);
  });

  const postPicture = (n: number) => ({ urlDefault: `https://sns-webpic-qc.xhscdn.com/1040g2sg31b8kq7r${n}abc0.png` });

  it("stores a replaced picture once, however often a refresh with another picture count is retried", async () => {
    const x = setup();
    await x.run(statePage({ desc: "一张", imageList: [picture("AAA")] }), on);
    x.http.fail.add("CCC");
    const changed = statePage({ desc: "两张", imageList: [picture("BBB"), picture("CCC")] });
    for (let n = 0; n < 4; n += 1) expect((await x.run(changed, on)).outcome).toBe("partial");
    expect([...x.binaryFiles.keys()].sort()).toEqual([`Evidence Inbox/Assets/${id}-01-2.png`, `Evidence Inbox/Assets/${id}-01.png`]);
    for (const name of ["01", "01-2"]) expect(x.text().split(`![[Evidence Inbox/Assets/${id}-${name}.png]]`)).toHaveLength(2);
    x.http.fail.clear();
    expect((await x.run(changed, on)).outcome).toBe("updated");
    expect(x.text()).not.toContain("图片沿用上次存的");
    const shown = [...x.text().matchAll(/!\[\[([^\]]+)\]\]/g)].map((match) => new TextDecoder().decode(x.binaryFiles.get(match[1]!)!.slice(4)));
    expect(shown).toEqual(["BBB", "CCC"]);
    expect(x.binaryFiles.size).toBe(3);
  });

  it("fetches the pictures of a picture-only post again after a first failure", async () => {
    const x = setup();
    const page = statePage({ title: "", desc: "", imageList: [postPicture(1), postPicture(2)] });
    x.http.fail.add("1040g2sg31b8kq7r2abc0");
    expect((await x.run(page, on)).outcome).toBe("partial");
    expect(x.text()).toContain("![图片 2](<");
    x.textFiles.set(x.path(), x.text().replace("## 我的笔记\n", "## 我的笔记\n我写的\n"));
    x.http.fail.clear();
    const again = await x.run(page, on);
    expect(again.reason).toBeUndefined();
    for (const n of [1, 2]) expect(x.text()).toContain(`![[Evidence Inbox/Assets/${id}-0${n}.png]]`);
    expect(x.text()).toContain("我写的");
    expect(x.fields().media_status).toBe("complete");
  });

  it("does not let a picture-only page replace saved text, or an error page fill in pictures", async () => {
    const x = setup();
    await x.run(statePage({ desc: "有字的正文", imageList: [postPicture(1)] }));
    const words = x.text();
    expect((await x.run(statePage({ desc: "", imageList: [postPicture(1)] }), on)).outcome).toBe("skipped");
    expect(x.text()).toBe(words);
    const y = setup();
    await y.run(statePage({ desc: "", imageList: [postPicture(1)] }));
    const before = y.text();
    expect((await y.run(statePage({ desc: "", imageList: [postPicture(3)] }, "", '<div class="error-page"></div>'), on)).outcome).toBe("skipped");
    expect(y.text()).toBe(before);
  });

  it("keeps the saved pictures when the image folder now set cannot be made", async () => {
    const x = setup();
    const note = statePage({ desc: "一张", imageList: [picture("AAA")] });
    await x.run(note, on);
    x.app.vault.createFolder = async () => { throw new Error("folder blocked"); };
    const result = await x.run(note, on, { mediaFolder: "Elsewhere" });
    expect(result.outcome).toBe("partial");
    expect(x.text()).toContain(`![[Evidence Inbox/Assets/${id}-01.png]]`);
    expect(x.text()).not.toContain("![图片 1](<");
  });

  it("follows picture links Obsidian shortened when the image folder was moved", async () => {
    const x = setup();
    const note = statePage({ desc: "一张", imageList: [picture("AAA")] });
    await x.run(note, on);
    const old = x.app.vault.getAbstractFileByPath(`Evidence Inbox/Assets/${id}-01.png`)!;
    const bytes = x.binaryFiles.get(old.path)!;
    await x.app.vault.delete(old);
    await x.app.vault.createBinary(`图片/${id}-01.png`, bytes);
    x.textFiles.set(x.path(), x.text().replace(`Evidence Inbox/Assets/${id}-01.png`, `${id}-01.png`));
    for (const options of [off, on]) {
      expect((await x.run(note, options, { mediaFolder: "图片" })).outcome).toBe("updated");
      expect(x.text()).toContain(`![[图片/${id}-01.png]]`);
      expect(x.binaryFiles.size).toBe(1);
    }
  });

  it("starts no AI once the import is cancelled during the last picture", async () => {
    const { app, textFiles } = fakeApp();
    const controller = new AbortController();
    const create = app.vault.createBinary.bind(app.vault);
    app.vault.createBinary = async (path, data) => { const file = await create(path, data); controller.abort(); return file; };
    const ai = fakeAi(() => "{}");
    const settings = normalizeSettings({ aiEnabled: true, ai: { provider: "claude-code", model: "haiku" } });
    const service = new EvidenceImportService(app, settings, new FakeHttp(), ai, controller.signal);
    await expect(service.importPreviews([preview(source(id, true))], { template: "creator", localizeImages: true, generateWithAi: true })).rejects.toThrow("操作已取消");
    expect(ai.calls).toHaveLength(0);
    expect(textFiles.size).toBe(0);
  });

  it("sends nothing to AI when a note shown as an update was deleted after the preview", async () => {
    const { app, textFiles } = fakeApp();
    const ai = fakeAi(() => "{}");
    const settings = normalizeSettings({ aiEnabled: true, ai: { provider: "claude-code", model: "haiku" } });
    const service = new EvidenceImportService(app, settings, new FakeHttp(), ai);
    const item = { ...preview(source(id)), duplicatePath: "Evidence Inbox/小红书/旧.md", duplicateManaged: true };
    const batch = await service.importPreviews([item], { template: "creator", localizeImages: false, generateWithAi: true });
    expect(ai.calls).toHaveLength(0);
    expect(batch.results[0]?.outcome).toBe("created");
    expect(textFiles.get(batch.results[0]!.path!)).toContain('ai_status: "not_requested"');
  });
});
