import type { App, TFile } from "obsidian";
import type { ImportOutcome, ImportResult, WriteNoteInput } from "../types";
import type { EvidenceInboxSettings } from "../settings";
import {
  managedFrontmatter,
  managedRegion,
  mergeManagedBlock,
  renderManagedBlock,
  renderNewNote
} from "../core/markdown";
import { joinVaultPath, safeFilename, stableNoteFilename } from "../core/paths";
import { sanitizeDiagnostic } from "../core/security";
import { noteClassName, withCssClass } from "../core/note-class";
import { SAMPLE_NOTE_ID } from "../core/sample";

async function ensureFolder(app: App, folderPath: string): Promise<void> {
  const parts = folderPath.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!await app.vault.adapter.exists(current)) await app.vault.createFolder(current);
  }
}

function resultOutcome(input: WriteNoteInput, base: "created" | "updated"): ImportOutcome {
  return input.captureState === "partial" || input.mediaState === "partial" || input.aiState === "failed"
    ? "partial"
    : base;
}

export interface WriteResult {
  outcome: ImportOutcome;
  path?: string;
  reason?: string;
  warnings?: string[];
}

const SOURCE_CHANGED = "写入前这篇笔记换成了别的来源（多半是同步）；没有写入，请重新导入。";
const EARLIER_KEPT = "你标注过的句子在新正文里找不到了；刷新前的原文留在来源区下面的“刷新前的来源区”。";

export interface ExistingSourceNote {
  file: TFile;
  content: string;
  managed: boolean;
}

/** The evidence_source_id of a note the metadata cache has not indexed yet. */
function sourceFrontmatter(content: string): { evidence_source_id?: string } | undefined {
  const block = content.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---/u)?.[1];
  const raw = block?.match(/^["']?evidence_source_id["']?\s*:\s*(.+)$/mu)?.[1]?.replace(/\s+#.*$/u, "").trim();
  if (!raw) return undefined;
  // Digits only, without quotes: reading it as a number would round it.
  if (/^\d+$/.test(raw)) return { evidence_source_id: raw };
  try {
    const parsed: unknown = JSON.parse(raw);
    return { evidence_source_id: typeof parsed === "string" || typeof parsed === "number" ? String(parsed) : "" };
  } catch {
    return { evidence_source_id: raw.replace(/^['"]|['"]$/g, "") };
  }
}

function isSource(frontmatter: Record<string, unknown> | undefined, sourceId: string): boolean {
  const id = frontmatter?.evidence_source_id;
  return (typeof id === "string" || typeof id === "number") && String(id).trim().toLowerCase() === sourceId.toLowerCase();
}

function frontmatterTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [];
}

/** An ISO time with its zone (`…Z`, `…+09:00`), the form 0.4.1 wrote. */
const ZONED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/**
 * How a file system that ignores case sees a name: macOS and Windows vaults treat `Case.md` and `case.md`, or `ſtudy`
 * and `study`, as one file. Compatibility folding then lower case comes close to what they do.
 */
function nameKey(path: string): string {
  return path.normalize("NFKC").toLowerCase();
}

/** Anything the user could have written: a non-empty text, a list, a number, a date. */
function hasValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function keepTimeForm(next: Record<string, unknown>, current: Record<string, unknown>, key: string, iso: string): void {
  if (typeof current[key] === "string" && ZONED_TIME.test(current[key])) next[key] = iso;
}

export class EvidenceVaultWriter {
  private readonly sourceIndex = new Map<string, TFile>();
  private sourceIndexPromise: Promise<void> | null = null;
  constructor(
    private readonly app: App,
    private readonly settings: EvidenceInboxSettings
  ) {}

  private async ensureSourceIndex(): Promise<void> {
    if (!this.sourceIndexPromise) {
      this.sourceIndexPromise = (async () => {
        for (const file of this.app.vault.getMarkdownFiles()) {
          // The metadata cache answers for every indexed note; reading bodies stalled large vaults on the first import.
          // Only a note Obsidian has not indexed yet is read, so an import right after startup still finds it.
          const cache = this.app.metadataCache.getFileCache(file);
          const frontmatter = cache ? cache.frontmatter : sourceFrontmatter(await this.app.vault.read(file));
          const candidate = String(frontmatter?.evidence_source_id ?? "").trim().toLowerCase();
          if (candidate && !this.sourceIndex.has(candidate)) this.sourceIndex.set(candidate, file);
        }
      })();
    }
    await this.sourceIndexPromise;
  }

  async findBySourceId(sourceId: string): Promise<TFile | null> {
    await this.ensureSourceIndex();
    return this.sourceIndex.get(sourceId.toLowerCase()) ?? null;
  }

  async inspectSource(sourceId: string): Promise<ExistingSourceNote | null> {
    const file = await this.findBySourceId(sourceId);
    if (!file) return null;
    const content = await this.app.vault.read(file);
    return {
      file,
      content,
      managed: managedRegion(content) !== null
    };
  }

  /**
   * Where a new note for this post would be saved, found the same way the save finds it, so the preview names the real file.
   * `reserved` holds paths already promised to earlier posts in the same preview.
   */
  async plannedPath(title: string, sourceId: string, reserved?: Set<string>): Promise<string> {
    const existing = await this.findBySourceId(sourceId);
    if (existing) return existing.path;
    const path = await this.availablePath(title, sourceId, reserved);
    reserved?.add(nameKey(path));
    return path;
  }

  private async availablePath(title: string, sourceId: string, reserved?: Set<string>): Promise<string> {
    const filename = stableNoteFilename(title, sourceId);
    const stem = filename.slice(0, -3);
    const free = async (candidate: string) => !reserved?.has(nameKey(candidate)) && !await this.app.vault.adapter.exists(candidate);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const suffix = attempt === 0 ? "" : `-${attempt + 1}`;
      const candidate = joinVaultPath(this.settings.captureFolder, `${stem}${suffix}.md`);
      if (await free(candidate)) return candidate;
    }
    // A hundred notes share the title: the 0.4.1 form with the post ID is unique to this post.
    const withId = joinVaultPath(this.settings.captureFolder, `${stem}--${safeFilename(sourceId, "source", 24)}.md`);
    if (await free(withId)) return withId;
    throw new Error("无法为笔记分配安全文件名。");
  }

  /** The previewed path, when it is one of the names this post can get in the capture folder and nothing has taken it since. */
  private async plannedPathIfFree(input: WriteNoteInput): Promise<string | undefined> {
    const path = input.plannedPath;
    if (!path) return undefined;
    const stem = stableNoteFilename(input.source.title, input.source.sourceId).slice(0, -3);
    const names = new Set([`${stem}.md`, `${stem}--${safeFilename(input.source.sourceId, "source", 24)}.md`]);
    for (let n = 2; n <= 100; n += 1) names.add(`${stem}-${n}.md`);
    const folder = joinVaultPath(this.settings.captureFolder);
    if (!path.startsWith(`${folder}/`) || !names.has(path.slice(folder.length + 1))) return undefined;
    return await this.app.vault.adapter.exists(path) ? undefined : path;
  }

  async writeNote(input: WriteNoteInput): Promise<WriteResult> {
    await ensureFolder(this.app, this.settings.captureFolder);
    const existing = await this.findBySourceId(input.source.sourceId);
    if (existing) {
      let replaced = false;
      let sameSource = true;
      let keptEarlier = false;
      // Checked on the text being replaced: a sync can put another post's note at this path after the lookup.
      await this.app.vault.process(existing, (current) => {
        sameSource = isSource(sourceFrontmatter(current), input.source.sourceId);
        if (!sameSource) return current;
        const merged = mergeManagedBlock(current, renderManagedBlock(input), input.source.capturedAt);
        replaced = merged.replaced;
        keptEarlier = merged.keptEarlier === true;
        return merged.content;
      });
      if (!sameSource) return { outcome: "skipped", path: existing.path, reason: SOURCE_CHANGED };
      const warnings = keptEarlier ? [EARLIER_KEPT] : [];
      if (!replaced) {
        return {
          outcome: "skipped",
          path: existing.path,
          reason: "已有同源笔记，但来源区标记缺失、位置不对，或笔记里另有引用的标记；为保护你的内容已跳过更新。"
        };
      }
      try {
        await this.app.fileManager.processFrontMatter(existing, (frontmatter: Record<string, unknown>) => {
          sameSource = isSource(frontmatter, input.source.sourceId);
          if (!sameSource) return;
          const currentTags = frontmatterTags(frontmatter.tags);
          const previousTemplate = frontmatter.knowledge_template;
          const previousAiState = frontmatter.ai_status;
          const previousMediaState = frontmatter.media_status;
          const next = managedFrontmatter(input);
          const nextTags = frontmatterTags(next.tags);
          // A source_title already in the note stays: 0.4.1 notes never had one, so it may be the user's own.
          if (hasValue(frontmatter.source_title)) delete next.source_title;
          // Dates keep the form the note already uses, so a refresh never drops the time or the time zone.
          keepTimeForm(next, frontmatter, "captured_at", input.source.capturedAt);
          if (input.source.publishedAt) keepTimeForm(next, frontmatter, "published_at", input.source.publishedAt);
          Object.assign(frontmatter, next, { tags: [...new Set([...currentTags, ...nextTags])] });
          withCssClass(frontmatter, this.settings.noteCssClass);
          // The sample has no post: an older sample note's made-up address goes.
          if (input.source.sample || input.source.sourceId === SAMPLE_NOTE_ID) delete frontmatter.source_url;
          if (input.preserveKnowledgeCard) {
            if (previousTemplate === undefined) delete frontmatter.knowledge_template;
            else frontmatter.knowledge_template = previousTemplate;
            if (previousAiState === undefined) delete frontmatter.ai_status;
            else frontmatter.ai_status = previousAiState;
          }
          if (input.preserveMediaState) {
            if (previousMediaState === undefined) delete frontmatter.media_status;
            else frontmatter.media_status = previousMediaState;
          }
        });
      } catch (error) {
        this.sourceIndex.set(input.source.sourceId.toLowerCase(), existing);
        return {
          outcome: "partial",
          path: existing.path,
          warnings,
          reason: `来源区已刷新，但 YAML 状态更新失败；重试可修复：${sanitizeDiagnostic(error)}`
        };
      }
      if (!sameSource) return { outcome: "skipped", path: existing.path, reason: SOURCE_CHANGED };
      this.sourceIndex.set(input.source.sourceId.toLowerCase(), existing);
      return { outcome: resultOutcome(input, "updated"), path: existing.path, warnings };
    }

    const path = await this.plannedPathIfFree(input) ?? await this.availablePath(input.source.title, input.source.sourceId);
    const file = await this.app.vault.create(path, renderNewNote(input, this.settings.noteCssClass));
    this.sourceIndex.set(input.source.sourceId.toLowerCase(), file);
    return { outcome: resultOutcome(input, "created"), path: file.path };
  }

  async writeReport(results: ImportResult[]): Promise<string> {
    await ensureFolder(this.app, this.settings.reportFolder);
    const now = new Date();
    const timestamp = now.toISOString().replace(/[:.]/g, "-");
    const path = joinVaultPath(this.settings.reportFolder, `导入报告-${timestamp}.md`);
    const counts = new Map<ImportOutcome, number>();
    for (const result of results) counts.set(result.outcome, (counts.get(result.outcome) ?? 0) + 1);
    const rows = results.map((result) => {
      const title = safeFilename(result.title, "未命名", 100).replace(/\|/g, "¦");
      const detail = result.reason
        ? sanitizeDiagnostic(result.reason).replace(/\|/g, "¦")
        : result.warnings.map((warning) => sanitizeDiagnostic(warning)).join("；").replace(/\|/g, "¦");
      const output = result.path
        ? `[打开笔记](</${result.path.split("/").map((part) => encodeURIComponent(part)).join("/")}>)`
        : "—";
      return `| ${result.outcome} | ${title} | ${output} | ${detail || "—"} |`;
    });
    const cssClass = noteClassName(this.settings.noteCssClass);
    const content = [
      "---",
      'generated_by: "evidence-inbox"',
      ...(cssClass ? [`cssclasses: [${JSON.stringify(cssClass)}]`] : []),
      `generated_at: ${JSON.stringify(now.toISOString())}`,
      `total: ${results.length}`,
      "---",
      "# Evidence Inbox 导入报告",
      "",
      `- 新建：${counts.get("created") ?? 0}`,
      `- 更新：${counts.get("updated") ?? 0}`,
      `- 部分完成：${counts.get("partial") ?? 0}`,
      `- 跳过：${counts.get("skipped") ?? 0}`,
      `- 失败：${counts.get("failed") ?? 0}`,
      "",
      "| 结果 | 标题 | 输出 | 说明 |",
      "| --- | --- | --- | --- |",
      ...rows,
      "",
      "> 报告不保存 Cookie、API Key、分享参数或原始页面数据。",
      ""
    ].join("\n");
    const file = await this.app.vault.create(path, content);
    return file.path;
  }
}
