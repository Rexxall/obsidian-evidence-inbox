import type { KnowledgeCard, KnowledgeTemplateId, WriteNoteInput } from "../types";
import { createPlaceholderCard, getTemplateDefinition } from "./knowledge-templates";
import { stripUrlSecrets } from "./security";
import { noteClassName } from "./note-class";
import { SAMPLE_NOTE_ID } from "./sample";

export const MANAGED_START = "<!-- evidence-inbox:managed:start -->";
export const MANAGED_END = "<!-- evidence-inbox:managed:end -->";
export const KNOWLEDGE_START = "<!-- evidence-inbox:knowledge:user-owned:start -->";
export const KNOWLEDGE_END = "<!-- evidence-inbox:knowledge:user-owned:end -->";
export const USER_START = "<!-- evidence-inbox:user:start -->";
export const USER_END = "<!-- evidence-inbox:user:end -->";

function yamlString(value: string | boolean): string {
  return JSON.stringify(value);
}

function yamlArray(values: string[]): string {
  return `[${values.map(yamlString).join(", ")}]`;
}

/**
 * Post text is shown as written, never run: HTML, links, embeds, code, math, comments and tags are neutralised,
 * while ordinary punctuation (1. 2. lists, 1-3-7, prices, emoji) stays as plain characters instead of a wall of backslashes.
 */
export function safeSourceText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      let next = line
        .replace(/\\/g, "\\\\")
        .replace(/&(?=#?[a-z0-9]+;)/giu, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/[`[\]$|^]/g, "\\$&")
        .replace(/!(?=\\\[)/g, "\\!")
        .replace(/%%/g, "\\%\\%")
        // A tag or a heading only starts at the line start or after a space.
        .replace(/(^|\s)#/gu, "$1\\#");
      // Leading indentation is kept as written (code and nested lists in tutorials); rules and setext underlines would become headings.
      if (/^\s*([-=*_])(?:\s*\1){2,}\s*$/.test(next)) next = `\\${next}`;
      if (/^\s*~~~/.test(next)) next = next.replace("~", "\\~");
      return next;
    })
    .join("\n")
    .trim();
}

/** "2026-12-07 10:34" in the reader's own time zone; the property keeps the full ISO time. */
export function localDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localDate(iso: string): string {
  return localDateTime(iso).slice(0, 10);
}

/** "2026-12-07T10:34:36": the form Obsidian shows as a date-and-time property, in the reader's time zone. */
export function localPropertyTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${localDateTime(iso).replace(" ", "T")}:${pad(date.getSeconds())}`;
}

function safeWikiPath(value: string): string {
  return value.replace(/[[\]|#^\r\n]/g, "-");
}

function renderList(values: string[]): string {
  return values.length ? values.map((value) => `- ${safeSourceText(value)}`).join("\n") : "- 未提供";
}

function renderKnowledgeCard(card: KnowledgeCard): string {
  const claims = card.claims
    .map((item) => `- **论点：** ${safeSourceText(item.claim)}\n  - **依据：** ${safeSourceText(item.evidence)}`)
    .join("\n");
  const fields = card.templateFields
    .map((field) => `### ${field.label}\n\n${safeSourceText(field.value)}`)
    .join("\n\n");
  return [
    `## ${getTemplateDefinition(card.template).label}`,
    "",
    "> [!warning] 待核验",
    "> 这是基于单一社交平台来源生成的整理草稿，不等于事实核验或个人结论。",
    "",
    "### 一句话核心洞察",
    "",
    safeSourceText(card.insight),
    "",
    "### 主要论点与依据",
    "",
    claims || "- 未提供",
    "",
    "### 需要进一步核验",
    "",
    renderList(card.verificationNeeded),
    "",
    "### 为什么与当前目标有关",
    "",
    safeSourceText(card.relevance),
    "",
    "### 可连接的项目或笔记",
    "",
    renderList(card.connections),
    "",
    "### 30 分钟下一步",
    "",
    safeSourceText(card.nextAction),
    "",
    fields
  ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n");
}

/** People-facing properties first (source, author, dates, tags), then the ones the plugin keeps for itself. */
export function managedFrontmatter(input: WriteNoteInput): Record<string, string | string[] | boolean> {
  return {
    // The sample is made up: no address to point at.
    ...(input.source.sourceId === SAMPLE_NOTE_ID ? {} : { source_url: input.source.canonicalUrl }),
    source_author: input.source.author,
    // Date and date-time forms that Obsidian's properties panel shows as dates, not long ISO strings.
    ...(input.source.publishedAt ? { published_at: localDate(input.source.publishedAt) } : {}),
    captured_at: localPropertyTime(input.source.capturedAt),
    tags: ["evidence-inbox", "source/xiaohongshu", ...input.source.tags],
    ...(input.source.sample ? { sample: true } : {}),
    source_title: input.source.title,
    evidence_inbox_version: "1",
    platform: input.source.platform,
    evidence_source_id: input.source.sourceId,
    source_kind: input.source.sourceKind,
    extraction_method: input.source.extractionMethod,
    capture_status: input.captureState,
    media_status: input.mediaState,
    ai_status: input.aiState,
    knowledge_template: input.template,
    source_tags: input.source.tags
  };
}

/** Properties the plugin keeps for duplicate checks and status; hidden in the properties panel when tidy properties is on. */
export const INTERNAL_PROPERTIES = [
  "evidence_inbox_version",
  "platform",
  "evidence_source_id",
  "source_title",
  "source_kind",
  "extraction_method",
  "capture_status",
  "media_status",
  "ai_status",
  "knowledge_template",
  "source_tags"
] as const;

export function renderFrontmatter(input: WriteNoteInput, cssClass = ""): string {
  const name = noteClassName(cssClass);
  const properties = { ...managedFrontmatter(input), ...(name ? { cssclasses: [name] } : {}) };
  const lines = Object.entries(properties).map(([key, value]) =>
    `${key}: ${Array.isArray(value) ? yamlArray(value) : yamlString(value)}`
  );
  return `---\n${lines.join("\n")}\n---`;
}

const NO_IMAGES_WARNING = "未提取到公开图片。";

function renderImages(input: WriteNoteInput): string {
  const images = input.source.images;
  if (!images.length) return "（公开页面未提供可归档图片）";
  // The sample's pictures exist only when drawn into the vault; its made-up addresses are never written into a note.
  if (input.source.sample) {
    const saved = images.flatMap((image) => image.localPath ? [`![[${safeWikiPath(image.localPath)}]]`] : []);
    const missing = images.filter((image) => !image.localPath);
    if (!missing.length) return saved.join("\n\n");
    const errors = [...new Set(missing.flatMap((image) => image.downloadError ? [image.downloadError] : []))];
    const note = errors.length
      ? `（示例的 ${missing.length} 张图片没存进库：${errors.map(safeSourceText).join("；")}）`
      : `（示例的 ${missing.length} 张图片没存进库：导入时关闭了“本地化图片”。）`;
    return [...saved, note].join("\n\n");
  }
  const embeds = images.map((image, index) => image.localPath
    ? `![[${safeWikiPath(image.localPath)}]]`
    : `![图片 ${index + 1}](<${stripUrlSecrets(image.remoteUrl)}>)`);
  const failed = images
    .map((image, index) => ({ index, error: image.downloadError }))
    .filter((item): item is { index: number; error: string } => Boolean(item.error));
  if (!failed.length) return embeds.join("\n\n");
  return [
    embeds.join("\n\n"),
    "",
    `> [!warning] ${failed.length} 张图片没存到本地`,
    "> 暂时显示小红书上的原图；原帖删除或图片过期后可能看不到。再次导入这条笔记会重新下载。",
    ...failed.map((item) => `> - 图片 ${item.index + 1}：${safeSourceText(item.error)}`)
  ].join("\n");
}

export function renderManagedBlock(input: WriteNoteInput): string {
  const source = input.source;
  const warnings = [
    ...source.warnings.filter((warning) => !(warning === NO_IMAGES_WARNING && source.images.length === 0)),
    ...(input.aiError ? [`AI 生成失败：${input.aiError}`] : [])
  ];
  const published = source.publishedAt ? ` · ${localDate(source.publishedAt)} 发布` : "";

  return [
    MANAGED_START,
    `> [!ei-source] ${safeSourceText(source.author) || "未知作者"}${published}`,
    // The bundled sample has no post behind it: a link would open a page that does not exist.
    source.sourceId === SAMPLE_NOTE_ID
      ? `> 示例笔记，没有原帖可打开 · 存于 ${localDateTime(source.capturedAt)}`
      : `> [在小红书打开原帖](${source.canonicalUrl}) · 存于 ${localDateTime(source.capturedAt)}`,
    "",
    warnings.length ? ["> [!warning] 需要留意", ...warnings.map((warning) => `> - ${safeSourceText(warning)}`)].join("\n") : "",
    "",
    "## 原始内容",
    "",
    safeSourceText(source.body) || "（未提取到正文，请打开原帖核对）",
    "",
    "## 原始图片",
    "",
    renderImages(input),
    MANAGED_END
  ].filter((line, index, lines) => line !== "" || lines[index - 1] !== "").join("\n");
}

export function renderKnowledgeBlock(input: WriteNoteInput): string {
  if (input.template === "raw") return "";
  return [
    KNOWLEDGE_START,
    "> [!tip] 用户内容保护区",
    "> 你可以直接修改下面的知识卡；重复导入只刷新来源区，不会覆盖这里。",
    "",
    renderKnowledgeCard(input.knowledgeCard ?? createPlaceholderCard(input.template)),
    KNOWLEDGE_END
  ].join("\n");
}

export function renderNewNote(input: WriteNoteInput, cssClass = ""): string {
  const knowledge = renderKnowledgeBlock(input);
  return [
    renderFrontmatter(input, cssClass),
    "",
    renderManagedBlock(input),
    ...(knowledge ? ["", knowledge] : []),
    "",
    USER_START,
    "## 我的笔记",
    "",
    "",
    USER_END,
    ""
  ].join("\n");
}

export interface MergeManagedResult {
  content: string;
  replaced: boolean;
}

/** Strips the container prefixes a fence may sit behind: block quotes and callouts (`>`), list items, indentation. */
function stripContainers(line: string): string {
  let rest = line;
  for (let guard = 0; guard < 20; guard += 1) {
    const next = rest
      .replace(/^[ \t]*>[ \t]?/, "")
      .replace(/^[ \t]*(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)[ \t]*/, "")
      .replace(/^[ \t]+/, "");
    if (next === rest) break;
    rest = next;
  }
  return rest;
}

/**
 * For each line, whether it belongs to a fenced code block, opening and closing lines included. Fences are found the
 * CommonMark way, also behind list, quote and callout prefixes and indentation: an opening run of three or more ` or ~
 * (a backtick fence has no backtick in its info string), closed by a run of the same character at least as long with
 * nothing after it. An unclosed fence runs to the end of the note.
 */
export function fencedLines(lines: string[]): boolean[] {
  const fenced: boolean[] = [];
  let open: { char: string; length: number } | null = null;
  for (const line of lines) {
    const rest = stripContainers(line);
    if (open) {
      fenced.push(true);
      const close = rest.match(/^(`{3,}|~{3,})[ \t]*$/);
      if (close && close[1]![0] === open.char && close[1]!.length >= open.length) open = null;
      continue;
    }
    const start = rest.match(/^(`{3,}|~{3,})(.*)$/);
    if (start && !(start[1]![0] === "`" && start[2]!.includes("`"))) {
      open = { char: start[1]![0]!, length: start[1]!.length };
      fenced.push(true);
      continue;
    }
    fenced.push(false);
  }
  return fenced;
}

function occurrences(content: string, marker: string): number[] {
  const found: number[] = [];
  for (let at = content.indexOf(marker); at >= 0; at = content.indexOf(marker, at + 1)) found.push(at);
  return found;
}

/**
 * The source region, or null when it cannot be told for certain; a refresh then skips the note and reports a conflict.
 *
 * With one start and one end marker in the whole note, that pair is the region (as in 0.5.0). With more, markers
 * quoted in code blocks are set aside: every other occurrence must stand alone at the start of its line, there must be
 * exactly one start and one end left, and the region between them must read like a source region ("## 原始内容").
 * Anything else is skipped, never written to.
 */
export function managedRegion(content: string): { start: number; end: number } | null {
  let starts = occurrences(content, MANAGED_START);
  let ends = occurrences(content, MANAGED_END);
  const plain = starts.length === 1 && ends.length === 1;
  if (!plain) {
    const lines = content.split("\n");
    const fenced = fencedLines(lines);
    const lineStarts: number[] = [];
    let offset = 0;
    for (const line of lines) {
      lineStarts.push(offset);
      offset += line.length + 1;
    }
    const lineOf = (at: number): number => {
      let index = lineStarts.length - 1;
      while (index > 0 && lineStarts[index]! > at) index -= 1;
      return index;
    };
    const outside = (positions: number[], marker: string): number[] | null => {
      const kept: number[] = [];
      for (const at of positions) {
        const index = lineOf(at);
        if (fenced[index]) continue;
        if (at !== lineStarts[index] || lines[index]!.trimEnd() !== marker) return null;
        kept.push(at);
      }
      return kept;
    };
    const keptStarts = outside(starts, MANAGED_START);
    const keptEnds = outside(ends, MANAGED_END);
    if (!keptStarts || !keptEnds) return null;
    starts = keptStarts;
    ends = keptEnds;
  }
  if (starts.length !== 1 || ends.length !== 1) return null;
  const start = starts[0]!;
  const end = ends[0]!;
  if (end < start) return null;
  const inside = content.slice(start + MANAGED_START.length, end);
  if ([MANAGED_START, KNOWLEDGE_START, KNOWLEDGE_END, USER_START, USER_END].some((marker) => inside.includes(marker))) return null;
  if (!plain && !/^## 原始内容[ \t]*$/m.test(inside)) return null;
  return { start, end };
}

export function mergeManagedBlock(existingContent: string, nextManagedBlock: string): MergeManagedResult {
  const region = managedRegion(existingContent);
  if (!region) return { content: existingContent, replaced: false };
  const { start, end } = region;
  const afterEnd = end + MANAGED_END.length;
  // Notes from 0.4.1 open the region with "# <title>"; it stays, so links to that heading keep landing.
  const heading = existingContent.slice(start + MANAGED_START.length, end).trimStart().match(/^# [^\n]+/)?.[0];
  const block = heading && nextManagedBlock.startsWith(`${MANAGED_START}\n`) && !nextManagedBlock.includes(`\n${heading}\n`)
    ? `${MANAGED_START}\n${heading}\n\n${nextManagedBlock.slice(MANAGED_START.length + 1)}`
    : nextManagedBlock;
  return {
    content: `${existingContent.slice(0, start)}${block}${existingContent.slice(afterEnd)}`,
    replaced: true
  };
}

export function templateNeedsCard(template: KnowledgeTemplateId): boolean {
  return template !== "raw";
}
