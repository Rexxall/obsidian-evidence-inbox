import type { App } from "obsidian";
import type {
  AiState,
  EvidenceSource,
  ImportOptions,
  ImportResult,
  MediaState,
  PreviewItem,
  PreviewSuccess
} from "../types";
import type { EvidenceInboxSettings } from "../settings";
import { aiAddressUnsafe, aiIsConfigured } from "../settings";
import { createPlaceholderCard } from "../core/knowledge-templates";
import { PLATFORM_BLOCK_MESSAGE, sanitizeDiagnostic, stripUrlSecrets, UNSAFE_AI_ADDRESS } from "../core/security";
import { UnsupportedXhsPageError, isRealText } from "../core/xhs-parser";
import { AiKnowledgeClient, type KnowledgeAi } from "../network/ai-client";
import { describeAiError } from "../ai/lang";
import type { HttpGateway } from "../network/http";
import { MediaDownloader, reuseExistingMedia } from "../network/media-downloader";
import { XhsPublicClient } from "../network/xhs-client";
import { EvidenceVaultWriter } from "../vault/vault-writer";
import { SAMPLE_NOTE_ID, SAMPLE_URL, SampleHttpGateway } from "../core/sample";
import { extractNoteIdFromUrl } from "../core/urls";
import { IMAGES_HEADING, managedRegion, showsSameText } from "../core/markdown";

/** The title a result gets for a link that could not be previewed. */
export const UNREADABLE_TITLE = "无法预览的链接";

export interface BatchImportResult {
  results: ImportResult[];
  reportPath?: string;
}

export interface BatchProgress {
  completed: number;
  total: number;
  label: string;
}

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  mapper: (value: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(values[index]!, index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()));
  return results;
}

function recoveryFor(error: unknown): string {
  const text = sanitizeDiagnostic(error);
  if (/已删除|http 404|http 410/i.test(text)) return "收藏里失效的帖子无法再取回；如果你之前存过，库里的那篇不会被改动。";
  if (error instanceof UnsupportedXhsPageError) return "确认它是公开笔记而不是主页/专辑，并在浏览器中检查链接仍可打开。";
  const message = sanitizeDiagnostic(error).toLowerCase();
  if (message.includes(PLATFORM_BLOCK_MESSAGE)) return "隔一段时间再试，或先在浏览器里打开原链接确认公开可见；插件不会尝试绕过平台限制。";
  if (message.includes("http 403") || message.includes("http 429")) return "稍后重试；插件不会尝试绕过平台限制。";
  if (message.includes("超时") || message.includes("network")) return "检查网络后重试该条链接。";
  return "打开原链接确认公开可见；若仍失败，请保留错误说明用于兼容性修复。";
}

/**
 * The one rule for replacing a saved post's text: the new text is real words from the page's post data. Anything else
 * (a summary-only page, a picture-only post, a sign-in, deleted or error page, whatever media it carries) leaves the
 * saved note, its text and its pictures as they are.
 */
export function canReplaceSavedText(source: EvidenceSource): boolean {
  return source.extractionMethod === "initial_state" && source.bodyFromState !== false && isRealText(source.body);
}

/** The words of the warning below; a note that carries it shows old and new pictures side by side. */
const KEPT_PICTURES = "图片沿用上次存的";

/**
 * A picture-only post brings no words, so it never replaces saved text. It may still bring pictures the note does not
 * have in the vault yet, as long as the note shows the same text as the page.
 */
function bringsMissingPictures(content: string, source: EvidenceSource): boolean {
  const region = managedRegion(content);
  if (!region || !source.pictureOnly || !source.images.length) return false;
  const shown = shownPictures(content);
  return (!shown.length || shown.includes(null)) && showsSameText(content.slice(region.start, region.end), source.body);
}

/** The pictures the note's source region shows, in order: a vault path, or null for one still shown from its address. */
function shownPictures(content: string): (string | null)[] {
  const region = managedRegion(content);
  if (!region) return [];
  const whole = content.slice(region.start, region.end);
  const source = whole.slice(Math.max(whole.lastIndexOf(`\n${IMAGES_HEADING}`), 0));
  return [...source.matchAll(/(?<!\\)!\[(?:\[([^\]|#\n]+)(?:[|#][^\]\n]*)?\]\]|[^\]\n]*\]\([^)\n]*\))/g)]
    .map((match) => match[1]?.trim() ?? null);
}

/** How many of the posts about to be imported are real posts (sent to AI when it is on) and how many are the sample. */
export function aiTargets(previews: PreviewItem[], selected: Set<number>): { real: number; sample: number } {
  let real = 0;
  let sample = 0;
  previews.forEach((item, index) => {
    if (item.kind !== "success" || !selected.has(index)) return;
    if (item.source.sample) sample += 1;
    else real += 1;
  });
  return { real, sample };
}

/** The bundled made-up post, however it was reached (the sample button, a retry, a pasted link): never fetched. */
function isSampleLink(url: string): boolean {
  return extractNoteIdFromUrl(url)?.toLowerCase() === SAMPLE_NOTE_ID;
}

function cloneSource(source: EvidenceSource): EvidenceSource {
  return { ...source, tags: [...source.tags], images: source.images.map((image) => ({ ...image })), warnings: [...source.warnings] };
}

export class EvidenceImportService {
  /** Pause between two page requests, so a batch reads like a person opening links one after another. */
  static pageGapMs = 1_200;

  private readonly publicClient: XhsPublicClient;
  private readonly sampleClient: XhsPublicClient;
  private readonly aiClient: AiKnowledgeClient | null;
  private readonly writer: EvidenceVaultWriter;

  constructor(
    private readonly app: App,
    private readonly settings: EvidenceInboxSettings,
    private readonly http: HttpGateway,
    private readonly ai: KnowledgeAi | null = null,
    private readonly signal?: AbortSignal,
    private readonly sample = false
  ) {
    this.publicClient = new XhsPublicClient(http, signal);
    this.sampleClient = new XhsPublicClient(new SampleHttpGateway(), signal);
    this.aiClient = ai ? new AiKnowledgeClient(ai, signal) : null;
    this.writer = new EvidenceVaultWriter(app, settings);
  }

  /** Reads the bundled sample page through the normal parser and writer, with no network and no AI. */
  static forSample(app: App, settings: EvidenceInboxSettings, signal?: AbortSignal): EvidenceImportService {
    return new EvidenceImportService(app, settings, new SampleHttpGateway(), null, signal, true);
  }

  private pause(ms: number): Promise<void> {
    if (ms <= 0 || this.signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = window.setTimeout(done, ms);
      const signal = this.signal;
      function done(): void {
        window.clearTimeout(timer);
        signal?.removeEventListener("abort", done);
        resolve();
      }
      signal?.addEventListener("abort", done, { once: true });
    });
  }

  /** The vault path a link in this note leads to, or the link as written when nothing is there. */
  private pictureAt(link: string, notePath: string): string {
    return this.app.vault.getAbstractFileByPath(link)?.path ?? this.app.metadataCache.getFirstLinkpathDest(link, notePath)?.path ?? link;
  }

  private assertActive(): void {
    if (this.signal?.aborted) throw new Error("操作已取消。");
  }

  async preview(
    urls: string[],
    onProgress?: (progress: BatchProgress) => void
  ): Promise<PreviewItem[]> {
    let completed = 0;
    // New notes in one batch that share a title get the names the save will give them (`-2`, `-3`).
    const reserved = new Set<string>();
    const plannedBySource = new Map<string, string>();
    const previews = await mapWithConcurrency(urls, 1, async (inputUrl, index): Promise<PreviewItem> => {
      if (index > 0) await this.pause(EvidenceImportService.pageGapMs);
      this.assertActive();
      try {
        const sample = this.sample || isSampleLink(inputUrl);
        const source = sample
          ? await this.sampleClient.fetchPublicNote(SAMPLE_URL)
          : await this.publicClient.fetchPublicNote(inputUrl);
        if (sample) source.sample = true;
        const existing = await this.writer.inspectSource(source.sourceId);
        // A link repeated in this batch is skipped at save time, so it does not take a file number.
        const plannedPath = existing?.file.path ?? plannedBySource.get(source.sourceId)
          ?? await this.writer.plannedPath(source.title, source.sourceId, reserved);
        plannedBySource.set(source.sourceId, plannedPath);
        return {
          kind: "success",
          inputUrl,
          source,
          plannedPath,
          ...(existing ? { duplicatePath: existing.file.path, duplicateManaged: existing.managed } : {}),
          ...(existing?.managed && !canReplaceSavedText(source) && !bringsMissingPictures(existing.content, source) ? { summaryOnly: true } : {})
        };
      } catch (error) {
        this.assertActive();
        return {
          kind: "failure",
          inputUrl,
          displayUrl: stripUrlSecrets(inputUrl),
          reason: sanitizeDiagnostic(error),
          recovery: recoveryFor(error)
        };
      } finally {
        completed += 1;
        onProgress?.({ completed, total: urls.length, label: "正在读取公开页面" });
      }
    });
    const seen = new Set<string>();
    return previews.map((preview) => {
      if (preview.kind === "failure") return preview;
      if (seen.has(preview.source.sourceId)) return { ...preview, batchDuplicate: true };
      seen.add(preview.source.sourceId);
      return preview;
    });
  }

  private async importOne(preview: PreviewSuccess, options: ImportOptions): Promise<ImportResult> {
    this.assertActive();
    const source = cloneSource(preview.source);
    if (preview.batchDuplicate) {
      return {
        outcome: "skipped",
        sourceId: source.sourceId,
        title: source.title,
        displayUrl: source.canonicalUrl,
        reason: "本批已有相同来源，已跳过重复项。",
        warnings: []
      };
    }
    const existing = await this.writer.inspectSource(source.sourceId);
    if (existing && !existing.managed) {
      return {
        outcome: "skipped",
        sourceId: source.sourceId,
        title: source.title,
        displayUrl: source.canonicalUrl,
        path: existing.file.path,
        reason: "已有同源笔记，但来源区标记缺失、位置不对，或笔记里另有引用的标记；未发起图片或 AI 请求，也未修改文件。",
        warnings: []
      };
    }
    // A page with only Open Graph data (no post data) may be a sign-in, deleted or error page, whatever it says:
    // it can start a new note, but never replaces the text of one already saved.
    if (existing?.managed && !canReplaceSavedText(source) && !bringsMissingPictures(existing.content, source)) {
      return {
        outcome: "skipped",
        sourceId: source.sourceId,
        title: source.title,
        displayUrl: source.canonicalUrl,
        path: existing.file.path,
        reason: "这次没读到帖子正文（可能是纯图帖、只有摘要，或登录、删除、错误页）；已存的原文和图片没有改动。",
        warnings: []
      };
    }
    let mediaState: MediaState = "skipped";
    // Obsidian may shorten a link when a file or folder is moved, so a path is looked up the way Obsidian follows it.
    const shown = existing ? shownPictures(existing.content).map((path) => path && this.pictureAt(path, existing.file.path)) : [];
    const embedded = new Set(shown.filter((path) => path !== null));
    const saved = source.sample ? [] : [...embedded].filter((path) => this.app.vault.getAbstractFileByPath(path));
    // A note does not say which address a saved picture came from. Once the number differs, "the first picture" may be
    // another one, so without a fresh download of all of them the saved set stays together.
    const pictureCount = source.images.length;
    const region = existing && managedRegion(existing.content);
    const mixed = Boolean(region && existing.content.slice(region.start, region.end).includes(KEPT_PICTURES));
    const renumbered = saved.length > 0 && (mixed || shown.length !== pictureCount);
    const keepSaved = (): void => {
      const fresh = source.images.filter((image) => image.localPath && !image.downloadError && !embedded.has(image.localPath));
      source.images = [...saved.map((localPath) => ({ remoteUrl: "", localPath })), ...fresh];
      source.warnings.push(`${KEPT_PICTURES} ${saved.length} 张：原帖这次给出 ${pictureCount} 张，没能逐张核对，可能和新正文对不上。`);
      mediaState = "partial";
    };
    const mediaWarnings: string[] = [];
    const preserveKnowledgeCard = Boolean(existing?.managed);
    // Shown as an update in the preview, and an update sends nothing to AI. The note is gone since: save it again, no more.
    const lostSincePreview = !existing && Boolean(preview.duplicatePath);
    let preserveMediaState = false;
    if (options.localizeImages && source.images.length > 0) {
      try {
        source.images = source.sample
          ? await new MediaDownloader(this.app, new SampleHttpGateway(), this.settings.mediaFolder, this.signal, true, embedded)
            .localize(source.sourceId, source.images)
          : await new MediaDownloader(this.app, this.http, this.settings.mediaFolder, this.signal, false, embedded)
            .localize(source.sourceId, source.images, (path) => mediaWarnings.push(`下载图片与本地图片不同，旧图保留在 ${path}`));
      } catch (error) {
        this.assertActive();
        const reason = `图片本地化失败：${sanitizeDiagnostic(error)}`;
        source.images = source.images.map((image) => ({ ...image, downloadError: reason }));
      }
      mediaState = source.images.some((image) => image.downloadError) ? "partial" : "complete";
      if (renumbered && mediaState === "partial") keepSaved();
    } else if (renumbered) {
      keepSaved();
    } else if (existing?.managed && !options.localizeImages && source.images.length > 0) {
      const reused = await reuseExistingMedia(this.app, this.settings.mediaFolder, source.sourceId, source.images, source.sample === true, embedded);
      source.images = reused.images;
      preserveMediaState = reused.reusedAll;
    } else if (source.images.length === 0) {
      mediaState = "skipped";
    }

    let aiState: AiState = options.template === "raw" || preserveKnowledgeCard || lostSincePreview ? "not_requested" : "disabled";
    let aiError: string | undefined;
    let knowledgeCard = options.template === "raw" ? undefined : createPlaceholderCard(options.template);
    // The sample is never sent to AI, however it was reached: the switch follows the post, not the button.
    if (!preserveKnowledgeCard && !lostSincePreview && options.template !== "raw" && options.generateWithAi && !source.sample) {
      if (!this.aiClient || !aiIsConfigured(this.settings, this.ai)) {
        aiState = "failed";
        aiError = this.ai && aiAddressUnsafe(this.settings, this.ai) ? UNSAFE_AI_ADDRESS : "AI 尚未完成配置，已保留可手填模板。";
      } else {
        // A cancel during the last picture must not still start a request or a program on this computer.
        this.assertActive();
        try {
          knowledgeCard = await this.aiClient.generate(source, options.template, this.settings);
          aiState = "complete";
        } catch (error) {
          this.assertActive();
          aiState = "failed";
          // Names the service and the next step; keys are already removed, and removed again here.
          aiError = sanitizeDiagnostic(describeAiError(error));
        }
      }
    }

    const captureState = canReplaceSavedText(source) ? "complete" : "partial";
    const writeInput = {
      source,
      ...(knowledgeCard ? { knowledgeCard } : {}),
      template: options.template,
      captureState,
      mediaState,
      aiState,
      preserveKnowledgeCard,
      preserveMediaState,
      plannedPath: preview.plannedPath,
      ...(aiError ? { aiError } : {})
    } as const;
    this.assertActive();
    const written = await this.writer.writeNote(writeInput);
    const warnings = [
      ...source.warnings,
      ...(written.warnings ?? []),
      ...mediaWarnings,
      ...source.images.flatMap((image) => image.downloadError ? [image.downloadError] : []),
      ...(aiError ? [aiError] : [])
    ];
    return {
      outcome: written.outcome,
      sourceId: source.sourceId,
      title: source.title,
      displayUrl: source.canonicalUrl,
      ...(written.path ? { path: written.path } : {}),
      ...(written.reason ? { reason: written.reason } : {}),
      warnings
    };
  }

  async importPreviews(
    previews: PreviewItem[],
    options: ImportOptions,
    onProgress?: (progress: BatchProgress) => void
  ): Promise<BatchImportResult> {
    const results: ImportResult[] = [];
    let completed = 0;
    for (const preview of previews) {
      this.assertActive();
      if (preview.kind === "failure") {
        results.push({
          outcome: "failed",
          title: UNREADABLE_TITLE,
          displayUrl: preview.displayUrl,
          reason: `${preview.reason} ${preview.recovery}`,
          warnings: []
        });
      } else {
        try {
          results.push(await this.importOne(preview, options));
        } catch (error) {
          this.assertActive();
          results.push({
            outcome: "failed",
            sourceId: preview.source.sourceId,
            title: preview.source.title,
            displayUrl: preview.source.canonicalUrl,
            reason: sanitizeDiagnostic(error),
            warnings: []
          });
        }
      }
      completed += 1;
      onProgress?.({ completed, total: previews.length, label: "正在保存" });
    }

    this.assertActive();

    const needsReport = results.length > 1 || results.some((result) => ["failed", "partial", "skipped"].includes(result.outcome));
    if (!needsReport) return { results };
    try {
      return { results, reportPath: await this.writer.writeReport(results) };
    } catch (error) {
      results.push({
        outcome: "failed",
        title: "导入报告",
        displayUrl: "local-report",
        reason: `内容已逐条处理，但报告写入失败：${sanitizeDiagnostic(error)}`,
        warnings: []
      });
      return { results };
    }
  }
}
