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
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();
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

const NO_BODY = "（未提取到正文，请打开原帖核对）";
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
  const keptLocal = failed.some(({ index }) => images[index]!.localPath);
  return [
    embeds.join("\n\n"),
    "",
    `> [!warning] ${failed.length} 张图片${keptLocal ? "未能更新" : "没存到本地"}`,
    keptLocal ? "> 再次导入这条笔记会重新下载。"
      : "> 暂时显示小红书上的原图；原帖删除或图片过期后可能看不到。再次导入这条笔记会重新下载。",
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
    BODY_HEADING,
    "",
    safeSourceText(source.body) || NO_BODY,
    "",
    IMAGES_HEADING,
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
  /** Some text the reader had marked is gone from the post: the earlier source text now stands below the region. */
  keptEarlier?: boolean;
}

function occurrences(content: string, marker: string): number[] {
  const found: number[] = [];
  for (let at = content.indexOf(marker); at >= 0; at = content.indexOf(marker, at + 1)) found.push(at);
  return found;
}

/** A marker the plugin wrote stands alone on its line; one inside a sentence, inline code or a list is quoted text. */
function aloneOnLine(content: string, start: number, marker: string): boolean {
  return (start === 0 || /[\r\n]/.test(content[start - 1]!)) && /^[ \t]*(?:[\r\n]|$)/.test(content.slice(start + marker.length));
}

/** Count all markers first. A lone quoted pair is still unsafe when its opening fence has not closed. */
function insideFence(before: string): boolean {
  let fence = "";
  for (const line of before.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:[-+*]\s+|\d+[.)]\s+)?(`{3,}|~{3,})(.*)$/);
    if (!match) continue;
    const run = match[1]!;
    if (!fence) fence = run;
    else if (run.startsWith(fence) && !match[2]!.trim()) fence = "";
  }
  return Boolean(fence);
}

/**
 * The source region, or null; a refresh then skips the note and reports a conflict. As in 0.5.0, the region is
 * replaced only when the whole note, code blocks included, has exactly one start and one end marker, in that order,
 * each alone on its line, with no other region inside. A marker quoted anywhere else (a code block, a callout) therefore skips the refresh:
 * the safe direction, since nothing the user wrote can be written over. Line endings do not matter: the markers
 * contain no line break and are counted as they are.
 */
export function managedRegion(content: string): { start: number; end: number } | null {
  const starts = occurrences(content, MANAGED_START);
  const ends = occurrences(content, MANAGED_END);
  if (starts.length !== 1 || ends.length !== 1) return null;
  const start = starts[0]!;
  const end = ends[0]!;
  if (end < start || !aloneOnLine(content, start, MANAGED_START) || !aloneOnLine(content, end, MANAGED_END)) return null;
  const before = content.slice(0, start);
  if (insideFence(before) || /(?:^|\n)[ \t]*>[^\n]*$/.test(before)) return null;
  if (before.lastIndexOf(USER_START) > before.lastIndexOf(USER_END) ||
      before.lastIndexOf(KNOWLEDGE_START) > before.lastIndexOf(KNOWLEDGE_END)) return null;
  const inside = content.slice(start + MANAGED_START.length, end);
  if ([KNOWLEDGE_START, KNOWLEDGE_END, USER_START, USER_END].some((marker) => inside.includes(marker))) return null;
  return { start, end };
}

const BODY_HEADING = "## 原始内容";
export const IMAGES_HEADING = "## 原始图片";
export const EARLIER_SOURCE_HEADING = "## 刷新前的来源区";

const BLOCK_ID = /(?:^|\s+)\^[A-Za-z0-9-]+\s*$/;
/** Highlights, block IDs and picture sizes: the plugin writes none of these anywhere in the region. */
const MARK_ANYWHERE = /(?<!\\)==[^\s=](?:.*?[^\s=])?==|(?:^|\s)\^[A-Za-z0-9-]+\s*$|!\[\[[^\]|]+\|/;
/** In the post text also what `safeSourceText` always escapes (links, code, comments, HTML), and bold or struck text. */
const MARK_IN_BODY = /(?<!\\)(?:\*\*\S.*?\*\*|~~\S.*?~~|\[\[|\[\^|\]\(|`|%%)|<[a-z!/]/i;

/** A line without the marks a reader can add, to find the same text again after a refresh. */
function unmarked(line: string): string {
  return line
    .replace(BLOCK_ID, "")
    .replace(/(?<!\\)%%.*?(?<!\\)%%/g, "")
    .replace(/!\[\[([^\]|]+)\|[^\]]*\]\]/g, "![[$1]]")
    .replace(/(?<![\\!])\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, "$1")
    .replace(/(?<!\\)\[\^[^\]]+\]/g, "")
    .replace(/(?<![\\!])\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/(?<!\\)(?:==|\*\*|~~|`)/g, "")
    // 0.4.1 escaped every punctuation mark.
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .trimEnd();
}

/** The text a saved region shows is what this body would show: refreshing the region then loses no words. */
export function showsSameText(region: string, body: string): boolean {
  const lines = region.split(/\r\n?|\n/);
  const from = lines.findIndex((line) => line.trim() === BODY_HEADING);
  const to = lines.findLastIndex((line) => line.trim() === IMAGES_HEADING);
  if (from < 0 || to < from) return false;
  const plain = (text: string[]) => text.map(unmarked).join("\n").trim();
  return plain(lines.slice(from + 1, to)) === plain((safeSourceText(body) || NO_BODY).split("\n"));
}

/**
 * What the reader marked in the old region, carried over to the same text in the new one. When a marked line is no
 * longer in the post, `earlier` holds the whole old source text, so nothing marked is lost and its block IDs still work.
 */
function carryMarks(oldRegion: string, nextBlock: string): { block: string; earlier: string } {
  const old = oldRegion.split(/\r\n?|\n/);
  const next = nextBlock.split("\n");
  const plainOld = old.map(unmarked);
  const plainNext = next.map(unmarked);
  const bodyStart = old.findIndex((line) => line.trim() === BODY_HEADING);
  const bodyEnd = old.findLastIndex((line) => line.trim() === IMAGES_HEADING);
  const inBody = (index: number) => bodyStart >= 0 && index > bodyStart && (bodyEnd < bodyStart || index < bodyEnd);
  const target = (index: number): number => {
    const text = plainOld[index]!;
    if (!text) return -1;
    const places = plainNext.flatMap((line, at) => line === text ? [at] : []);
    // With one of several equal lines gone, which one is left is a guess.
    if (places.length !== plainOld.filter((line) => line === text).length) return -1;
    return places[plainOld.slice(0, index).filter((line) => line === text).length]!;
  };
  // Marks that open on one line and close on a later one move together or not at all.
  const spans = new Map<number, [number, number]>();
  const text = old.join("\n");
  for (const match of text.matchAll(/(?<!\\)(==|\*\*|~~)(?=[^\s=*~])((?:(?!\1|\n[ \t]*\n)[\s\S])*)\1/g)) {
    const from = text.slice(0, match.index).split("\n").length - 1;
    const to = from + match[0].split("\n").length - 1;
    for (let index = from; to > from && index <= to; index += 1) spans.set(index, [from, to]);
  }
  const added = new Map<number, string>();
  const carried = new Set<number>();
  let firstLost = -1;
  old.forEach((line, index) => {
    const span = spans.get(index);
    if (!span && !MARK_ANYWHERE.test(line) && !(inBody(index) && MARK_IN_BODY.test(line))) return;
    // An ID on its own line names the block above it.
    const ownLine = /^\s*\^/.test(line);
    let owner = index;
    if (ownLine) do owner -= 1; while (owner >= 0 && !old[owner]!.trim());
    const at = owner < 0 ? -1 : target(owner);
    const whole = !span || Array.from({ length: span[1] - span[0] + 1 }, (_, step) => target(span[0] + step))
      .every((place, step) => place >= 0 && place === at - index + span[0] + step);
    if (at < 0 || !whole) {
      if (firstLost < 0) firstLost = index;
      return;
    }
    carried.add(index);
    if (ownLine) added.set(at, `\n\n${line.trim()}`);
    else next[at] = line;
  });
  const block = next.map((line, index) => `${line}${added.get(index) ?? ""}`).join("\n");
  if (firstLost < 0) return { block, earlier: "" };
  const earlier = old.slice(Math.min(Math.max(bodyStart, 0), firstLost))
    .filter((line) => ![BODY_HEADING, IMAGES_HEADING].includes(line.trim()));
  // A block ID that moved to the new text must not name two blocks.
  const moved = new Set([...carried].flatMap((index) => old[index]!.match(BLOCK_ID)?.[0].trim() ?? []));
  return {
    block,
    earlier: earlier.map((line) => moved.has(line.match(BLOCK_ID)?.[0].trim() ?? "") ? line.replace(BLOCK_ID, "") : line).join("\n").trim()
  };
}

/** `refreshedAt` dates the earlier source text, when some of it has to be kept. */
export function mergeManagedBlock(existingContent: string, nextManagedBlock: string, refreshedAt = ""): MergeManagedResult {
  const region = managedRegion(existingContent);
  if (!region) return { content: existingContent, replaced: false };
  const { start, end } = region;
  const afterEnd = end + MANAGED_END.length;
  // Notes from 0.4.1 open the region with "# <title>"; it stays, so links to that heading keep landing.
  const heading = existingContent.slice(start + MANAGED_START.length, end).trimStart().match(/^# [^\r\n]+/)?.[0];
  const block = heading && nextManagedBlock.startsWith(`${MANAGED_START}\n`) && !nextManagedBlock.includes(`\n${heading}\n`)
    ? `${MANAGED_START}\n${heading}\n\n${nextManagedBlock.slice(MANAGED_START.length + 1)}`
    : nextManagedBlock;
  const { block: marked, earlier } = carryMarks(existingContent.slice(start + MANAGED_START.length, end), block);
  const kept = earlier
    ? `\n\n${EARLIER_SOURCE_HEADING}${refreshedAt ? `（${localDateTime(refreshedAt)}）` : ""}\n\n你标注过的句子在新正文里找不到了，所以把刷新前的原文留在这里；不需要可以删掉。\n\n${earlier}`
    : "";
  return {
    content: `${existingContent.slice(0, start)}${marked}${kept}${existingContent.slice(afterEnd)}`,
    replaced: true,
    ...(earlier ? { keptEarlier: true } : {})
  };
}

export function templateNeedsCard(template: KnowledgeTemplateId): boolean {
  return template !== "raw";
}
