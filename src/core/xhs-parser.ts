import type { EvidenceSource, RemoteImage } from "../types";
import { canonicalXhsUrl, extractNoteIdFromUrl } from "./urls";
import { isAllowedMediaUrl, stripShareSecrets } from "./security";

type JsonRecord = Record<string, unknown>;

const INITIAL_STATE_PATTERN = /window\.__INITIAL_STATE__\s*=\s*/g;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"'
  };
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const hexadecimal = entity[1]?.toLowerCase() === "x";
      const digits = hexadecimal ? entity.slice(2) : entity.slice(1);
      const codePoint = Number.parseInt(digits, hexadecimal ? 16 : 10);
      if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

function cleanText(value: string, keepIndent = false): string {
  const text = decodeHtmlEntities(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
  return keepIndent ? text.replace(/^\n+/, "") : text.trimStart();
}

/** Replaces JavaScript's unquoted `undefined` token without touching string values. */
export function normalizeInitialStateJson(value: string): string {
  let output = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      output += character;
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      output += character;
      continue;
    }
    if (value.startsWith("undefined", index)) {
      const before = value[index - 1] ?? "";
      const after = value[index + "undefined".length] ?? "";
      if (!/[A-Za-z0-9_$]/.test(before) && !/[A-Za-z0-9_$]/.test(after)) {
        output += "null";
        index += "undefined".length - 1;
        continue;
      }
    }
    output += character;
  }
  return output;
}

export function extractInitialState(html: string): JsonRecord | null {
  INITIAL_STATE_PATTERN.lastIndex = 0;
  const marker = INITIAL_STATE_PATTERN.exec(html);
  if (!marker) return null;
  const start = marker.index + marker[0].length;
  const end = html.indexOf("</script>", start);
  if (end < 0) return null;
  const raw = html.slice(start, end).trim().replace(/;\s*$/, "");
  if (!raw || raw.length > 8_000_000) return null;
  try {
    return asRecord(JSON.parse(normalizeInitialStateJson(raw)));
  } catch {
    return null;
  }
}

function getMetaContent(html: string, key: string): string {
  const tagPattern = /<meta\b[^>]*>/gi;
  const attributePattern = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const tagMatch of html.matchAll(tagPattern)) {
    const attributes: Record<string, string> = {};
    attributePattern.lastIndex = 0;
    for (const attributeMatch of tagMatch[0].matchAll(attributePattern)) {
      const name = (attributeMatch[1] ?? "").toLowerCase();
      attributes[name] = decodeHtmlEntities(attributeMatch[2] ?? attributeMatch[3] ?? attributeMatch[4] ?? "");
    }
    if ((attributes.property ?? attributes.name)?.toLowerCase() === key.toLowerCase()) {
      return cleanText(attributes.content ?? "", key === "og:description" || key === "description");
    }
  }
  return "";
}

function getHtmlTitle(html: string): string {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  return cleanText(title.replace(/\s*[-|]\s*小红书\s*$/u, ""));
}

function selectNote(state: JsonRecord | null, requestedNoteId: string | null): { id: string; note: JsonRecord } | null {
  const noteRoot = asRecord(state?.note);
  const detailMap = asRecord(noteRoot?.noteDetailMap);
  if (!detailMap) return null;
  const ids = Object.keys(detailMap);
  const id = requestedNoteId
    ? (detailMap[requestedNoteId] ? requestedNoteId : undefined)
    : (ids.length === 1 ? ids[0] : undefined);
  if (!id) return null;
  const detail = asRecord(detailMap[id]);
  const note = asRecord(detail?.note) ?? detail;
  return note ? { id, note } : null;
}

/** Real words: not blank, and not a whole deleted, sign-in or check notice. */
export function isRealText(value: unknown): boolean {
  const text = typeof value === "string" ? value.trim() : "";
  return Boolean(text) && !isNoticeText(text, DELETED_NOTICE) && !isNoticeText(text, CHALLENGE_NOTICE);
}

/** Names placeholder and error pictures go by; a file is one when a whole word of its name is one of these. */
const PLACEHOLDER_WORDS = new Set(["default", "placeholder", "deleted", "error", "login", "captcha", "verify", "avatar", "404", "blank", "empty"]);

/**
 * An address that looks like a real picture or video file of a post: on the Xiaohongshu media CDN (not the site, not
 * the front-end static host), with a long file name the way post media has, and no placeholder word in that name.
 * Only the file name is read, word by word, so a date folder such as `20241207140405` is never taken for "404".
 * `allowHttp` is for telling a video post apart only; nothing is downloaded from such an address.
 */
function isPostMediaUrl(value: unknown, allowHttp = false): boolean {
  let text = asString(value);
  if (allowHttp && /^http:\/\//i.test(text)) text = text.replace(/^http:/i, "https:");
  if (!text || !isAllowedMediaUrl(text)) return false;
  try {
    const url = new URL(text);
    const host = url.hostname.toLowerCase();
    if (!host.endsWith(".xhscdn.com") || host.startsWith("fe-")) return false;
    const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
    const name = last.split("!")[0]!.replace(/\.[a-z0-9]{2,5}$/i, "");
    return last.length >= 16 && !name.toLowerCase().split(/[^a-z0-9]+/).some((word) => PLACEHOLDER_WORDS.has(word));
  } catch {
    return false;
  }
}

const ERROR_PAGE_TOKENS = new Set(["error-page", "errorpage", "error-container", "page-404", "not-found", "notfound", "captcha", "captcha-container", "verify-page", "verify-container", "login-page"]);

/** A hidden container. The page's own `html` and `body` do not count: a page may show itself only once it has loaded. */
function hidesContent(tag: string): boolean {
  return !/^<(?:html|body)\b/i.test(tag) && (/\shidden(?=[\s=>/])/i.test(tag.replace(/"[^"]*"|'[^']*'/g, '""')) ||
    /\sstyle\s*=\s*(?:"[^"]*\bdisplay\s*:\s*none\b|'[^']*\bdisplay\s*:\s*none\b)/i.test(tag));
}

/** Where the element opened by `tag` ends; its own start when it is never closed, so nothing after it is taken as hidden. */
function closingTag(html: string, tag: string, start: number): number {
  const name = tag.match(/^<([a-z][a-z0-9-]*)/i)?.[1];
  if (!name || tag.endsWith("/>")) return start;
  const same = new RegExp(`<(/?)${name}(?=[\\s>/])[^<>]*>`, "gi");
  same.lastIndex = start;
  let depth = 0;
  for (let match = same.exec(html); match; match = same.exec(html)) {
    if (!match[1]) depth += match[0].endsWith("/>") ? 0 : 1;
    else if (--depth === 0) return match.index;
  }
  return start;
}

/**
 * Whole-page signs of an error, sign-in or check page: an element whose id or one whole class name is such a page's
 * container (`error-page`, `captcha-container`…; `verify-icon` is not one).
 */
function errorPageStructure(html: string): "error" | "login-dialog" | undefined {
  let loginDialog = false;
  let hiddenUntil = 0;
  for (const match of html.matchAll(/<[a-z][^<>]*>/gi)) {
    const tag = match[0];
    // What sits inside a hidden element is not shown either.
    if (match.index < hiddenUntil) continue;
    if (hidesContent(tag)) hiddenUntil = closingTag(html, tag, match.index);
    if (/\shidden(?:\s|=|>)|\sstyle\s*=\s*["'][^"']*\bdisplay\s*:\s*none\b/i.test(tag)) continue;
    for (const attribute of tag.matchAll(/\s(?:id|class)\s*=\s*(?:["']([^"']*)["']|([^\s"'>]+))/gi)) {
      for (const token of (attribute[1] ?? attribute[2]!).toLowerCase().split(/\s+/)) {
        if (token === "login-container") loginDialog = true;
        else if (ERROR_PAGE_TOKENS.has(token)) return "error";
      }
    }
  }
  return loginDialog ? "login-dialog" : undefined;
}

function hasErrorCode(state: JsonRecord | null): boolean {
  const codes = [state?.errorCode, state?.error_code, asRecord(state?.note)?.errorCode, asRecord(state?.note)?.error_code];
  return codes.some((code) => (typeof code === "number" || typeof code === "string") && !["", "0"].includes(String(code).trim()));
}

function hasPostPicture(note: JsonRecord): boolean {
  return asArray(note.imageList ?? note.images).some((item) => {
    const record = asRecord(item);
    if (!record) return isPostMediaUrl(item);
    const infoUrls = asArray(record.infoList).map((info) => asRecord(info)).flatMap((info) => [info?.url, info?.urlDefault, info?.urlPre]);
    return [record.urlDefault, record.urlPre, record.url, record.originUrl, ...infoUrls].some((url) => isPostMediaUrl(url));
  });
}

/** A video post: `type: "video"` and a stream (`media.stream.<codec>[].masterUrl` or `backupUrls`) on the media CDN. */
function hasPostVideo(note: JsonRecord): boolean {
  if (asString(note.type).toLowerCase() !== "video") return false;
  const stream = asRecord(asRecord(asRecord(note.video)?.media)?.stream);
  if (!stream) return false;
  return Object.values(stream).some((codec) => asArray(codec).some((entry) => {
    const record = asRecord(entry);
    return Boolean(record) && [record!.masterUrl, ...asArray(record!.backupUrls)].some((url) => isPostMediaUrl(url, true));
  }));
}

function extractAuthor(note: JsonRecord): string {
  const user = asRecord(note.user);
  return asString(user?.nickname ?? user?.nickName ?? user?.name ?? note.nickname ?? note.author);
}

function extractTags(note: JsonRecord, body: string): string[] {
  const tags = new Set<string>();
  for (const item of asArray(note.tagList ?? note.tags)) {
    const record = asRecord(item);
    const tag = [...stripShareSecrets(cleanText(asString(record?.name ?? record?.title ?? item))).replace(/^#/, "")].slice(0, 50).join("");
    if (tag) tags.add(tag);
  }
  for (const match of body.matchAll(/#([\p{L}\p{N}_-]{1,50})/gu)) {
    const tag = match[1]?.trim();
    if (tag) tags.add(tag);
  }
  return [...tags].slice(0, 50);
}

function firstAllowedUrl(values: unknown[]): string {
  for (const value of values) {
    const candidate = asString(value);
    if (candidate && isAllowedMediaUrl(candidate)) return candidate;
  }
  return "";
}

function imageUrlFromRecord(record: JsonRecord): string {
  const infoUrls = asArray(record.infoList)
    .map((item) => asRecord(item))
    .flatMap((item) => [item?.url, item?.urlDefault, item?.urlPre]);
  return firstAllowedUrl([
    record.urlDefault,
    record.urlPre,
    record.url,
    record.originUrl,
    ...infoUrls
  ]);
}

function extractImages(note: JsonRecord, html: string): RemoteImage[] {
  const seen = new Set<string>();
  const images: RemoteImage[] = [];
  for (const item of asArray(note.imageList ?? note.images)) {
    const record = asRecord(item);
    const remoteUrl = record ? imageUrlFromRecord(record) : asString(item);
    if (remoteUrl && isAllowedMediaUrl(remoteUrl) && !seen.has(remoteUrl)) {
      seen.add(remoteUrl);
      images.push({ remoteUrl });
    }
  }
  const ogImage = getMetaContent(html, "og:image");
  if (ogImage && isAllowedMediaUrl(ogImage) && !seen.has(ogImage)) images.push({ remoteUrl: ogImage });
  return images.slice(0, 30);
}

function normalizePublishedAt(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds = value < 10_000_000_000 ? value * 1000 : value;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  const stringValue = asString(value);
  if (!stringValue) return undefined;
  const numeric = Number(stringValue);
  if (Number.isFinite(numeric)) return normalizePublishedAt(numeric);
  const date = new Date(stringValue);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export interface ParseXhsPageOptions {
  requestedUrl: string;
  capturedAt?: string;
}

const DELETED_NOTICE = /^(?:抱歉[，,]?\s*)?(?:(?:作者|用户)?已删除(?:这篇|该|此)?(?:笔记|内容|帖子)|(?:这篇|该|此|当前)?(?:笔记|内容|页面|帖子)(?:已被?(?:作者)?删除|不存在|已失效|已下架|无法(?:浏览|查看|访问)|暂时无法(?:浏览|查看)|仅作者可见))$/i;
/** Short words a real post can be titled with ("404", "登录"): a notice only when the page has nothing else. */
const WEAK_NOTICE = /^(?:verify|verification|(?:page )?not found|404|登录)$/i;
const CHALLENGE_NOTICE = /^(?:请(?:先)?登录后重试(?:[（(]错误码\s*\d+[）)])?|captcha|verify|verification|access denied|(?:page )?not found|404|安全验证|访问受限|页面不存在|笔记不存在|内容不存在|登录|请(?:先)?登录(?:后(?:继续)?(?:查看|浏览)(?:完整)?(?:笔记|内容)?)?|登录后(?:即可)?(?:查看|浏览)(?:完整)?(?:笔记|内容)?)$/i;

/** What platform notices add after the first sentence: check the link, try later, go back to the home page. */
const NOTICE_HINT = /^(?:请|可以?|试试|稍后|返回|回到|去)?.{0,8}(?:重试|再试|刷新(?:页面|重试)?|检查链接|返回首页|首页(?:看看)?吧?)$|^(?:或者?|也可以?)?(?:请|去)?(?:打开|前往|下载)(?:小红书)?(?:app|应用|客户端)?(?:查看|浏览)?$/iu;
/** Looser wording of a notice's sentence; read only on a page that also shows an error or check container. */
const NOTICE_SENTENCE = /^(?:很?抱歉|(?:您|你)?(?:访问的|当前|该|此|这篇)?(?:笔记|内容|页面|帖子|链接|作品)?(?:暂时|已经?|被)*(?:不存在|无法(?:展示|显示|查看|浏览|访问|获取)|删除|失效|下架)|请.{0,6}(?:登录|验证).{0,8}|访问受限|(?:网络|系统|服务器?)?(?:出错|错误|异常)了?)$/;

/** True when the whole text, without the site name and closing punctuation, is a platform notice. */
function isNoticeText(value: string, notice: RegExp): boolean {
  const text = value
    .replace(/\s*[-|_–—]\s*(?:小红书|xiaohongshu|rednote)\s*$/i, "")
    .replace(/^\s*(?:小红书|xiaohongshu|rednote)\s*[-|_–—]\s*/i, "")
    .replace(/[\s。.!！~～]+$/u, "")
    .trim();
  if (!text) return false;
  if (notice.test(text)) return true;
  const [first, ...rest] = text.split(/[\s，,。.；;！!]+/u).filter(Boolean);
  return rest.length > 0 && !WEAK_NOTICE.test(first!) && notice.test(first!) && rest.every((part) => NOTICE_HINT.test(part));
}

/** On a page that shows an error or check container, a short text about it is that page's message, not the post. */
function isErrorPageText(value: unknown): boolean {
  const text = asString(value);
  const sentences = text.split(/[\s，,。.；;！!]+/u).filter(Boolean);
  return !isRealText(value) || NOTICE_SENTENCE.test(sentences[0]!)
    && sentences.every((sentence) => NOTICE_SENTENCE.test(sentence) || NOTICE_HINT.test(sentence));
}

export class UnsupportedXhsPageError extends Error {
  constructor(message = "没有在公开页面中找到可导入的小红书笔记。") {
    super(message);
    this.name = "UnsupportedXhsPageError";
  }
}

export function parseXhsPage(html: string, options: ParseXhsPageOptions): EvidenceSource {
  if (!html.trim()) throw new UnsupportedXhsPageError("小红书返回了空页面。");
  const requestedNoteId = extractNoteIdFromUrl(options.requestedUrl);
  const metadataNoteId = extractNoteIdFromUrl(getMetaContent(html, "og:url"));
  const state = extractInitialState(html);
  if (hasErrorCode(state)) throw new UnsupportedXhsPageError("小红书返回了验证、登录或不可用页面。");
  const candidate = selectNote(state, requestedNoteId);
  // A real post can include a login dialog or an unused captcha box. When its own text is missing, an error or
  // verification page must never stand in for it.
  const structure = errorPageStructure(html);
  const isNotice = (text: string) => isNoticeText(text, DELETED_NOTICE) ||
    isNoticeText(text, CHALLENGE_NOTICE) && !isNoticeText(text, WEAK_NOTICE);
  const strongNotice = structure === "error" && isErrorPageText(candidate?.note.desc) || [getHtmlTitle(html), getMetaContent(html, "og:title"),
    asString(candidate?.note.title) || asString(candidate?.note.displayTitle),
    asString(candidate?.note.desc) || asString(candidate?.note.content)]
    .some(isNotice);
  const pageNotice = strongNotice || isNotice(getMetaContent(html, "og:description")) || structure !== undefined;
  // Post data: real words, or real post media on a page that does not say it is a notice. Media fields alone never
  // outweigh such a page; IDs, a type, empty users or placeholder addresses are what error shells carry too.
  const candidateNote = candidate?.note ?? {};
  const selected = candidate && (
    [candidateNote.title, candidateNote.displayTitle, candidateNote.desc, candidateNote.content].some(isRealText) ||
    (hasPostPicture(candidateNote) || hasPostVideo(candidateNote)) && !pageNotice
  ) ? candidate : null;
  // A deleted or private post comes back as an error shell: say so, instead of a generic parsing failure.
  // The shell may still name the post in og:url, so its title or summary is read as a whole notice; a post that only
  // talks about deletion (《如何恢复已删除的照片》) is not one.
  if (!selected && (
    isNoticeText(getHtmlTitle(html), DELETED_NOTICE) ||
    isNoticeText(getMetaContent(html, "og:title"), DELETED_NOTICE) ||
    isNoticeText(getMetaContent(html, "og:description") || getMetaContent(html, "description"), DELETED_NOTICE) ||
    !metadataNoteId && /not found|页面不存在|笔记不存在|内容不存在|已删除|无法浏览/i.test(getHtmlTitle(html))
  )) {
    throw new UnsupportedXhsPageError("原帖已删除、设为私密，或分享链接已过期。");
  }
  const note = selected?.note ?? {};
  const embeddedNoteId = asString(note.id ?? note.noteId);
  if (selected && embeddedNoteId && embeddedNoteId.toLowerCase() !== selected.id.toLowerCase()) {
    throw new UnsupportedXhsPageError("公开页面返回了不一致的笔记标识，已停止导入。");
  }
  const identifiers = [requestedNoteId, metadataNoteId, selected?.id, embeddedNoteId].filter((value): value is string => Boolean(value));
  if (new Set(identifiers.map((value) => value.toLowerCase())).size > 1) {
    throw new UnsupportedXhsPageError("公开页面返回了不一致的笔记标识，已停止导入。");
  }
  if (!selected) {
    if (!metadataNoteId || requestedNoteId && metadataNoteId !== requestedNoteId) {
      throw new UnsupportedXhsPageError("页面没有提供与链接一致的公开笔记证据。");
    }
  }
  const rawSourceId = embeddedNoteId || selected?.id || metadataNoteId || "";
  if (!rawSourceId || !/^[0-9a-fA-F]{24}$/.test(rawSourceId)) {
    throw new UnsupportedXhsPageError("该链接不是公开笔记，或页面结构暂不受支持。");
  }
  const sourceId = rawSourceId.toLowerCase();

  const title = stripShareSecrets(cleanText(
    asString(note.title) || asString(note.displayTitle) || getMetaContent(html, "og:title") || getHtmlTitle(html)
  )) || "未命名小红书笔记";
  const stateBody = [note.desc, note.content]
    .map((value) => typeof value === "string" ? cleanText(value, true) : "")
    .find(Boolean) ?? "";
  const summary = cleanText(getMetaContent(html, "og:description") || getMetaContent(html, "description"), true);
  // Beside post data, a summary that is only a sign-in or error notice is not the post's text.
  const body = stripShareSecrets(stateBody || (selected && !isRealText(summary) ? "" : summary));
  const bodyFromState = Boolean(selected && stateBody && !strongNotice);
  const author = stripShareSecrets(extractAuthor(note) || getMetaContent(html, "author")) || "未知作者";
  const images = extractImages(note, html);
  // The title is read as a whole notice ("安全验证 - 小红书"), so a post titled 《网页显示页面不存在时怎么办》 is not one.
  // These notice rules only give a clearer message; a refresh never replaces a saved post with an Open Graph-only page.
  const weakTitleWithSummary = isNoticeText(getHtmlTitle(html), WEAK_NOTICE) && isRealText(body) && !pageNotice;
  const hasChallengeShell = (!weakTitleWithSummary && isNoticeText(getHtmlTitle(html), CHALLENGE_NOTICE))
    || /(?:id|class)=["'][^"']*(?:captcha|verify|error-page)[^"']*["']/i.test(html);
  if (!selected && hasChallengeShell) {
    throw new UnsupportedXhsPageError("小红书返回了验证、登录或不可用页面。");
  }
  if (!selected && !body && images.length === 0) {
    throw new UnsupportedXhsPageError("公开元数据不足，无法确认这是一篇可归档笔记。");
  }
  const sourceType = asString(note.type).toLowerCase();
  const warnings: string[] = [];
  if (!body) warnings.push("未提取到正文，请打开原链接核对。");
  if (images.length === 0 && sourceType !== "video") warnings.push("未提取到公开图片。");

  const publishedAt = normalizePublishedAt(note.time ?? note.publishTime ?? note.lastUpdateTime);
  if (selected && body && !bodyFromState) warnings.push("这次没读到可信的完整正文，存下的可能是摘要或提示页文字；请打开原帖核对。");
  if (!selected) warnings.push("仅提取到公开 Open Graph 元数据，正文可能被截断。");
  return {
    platform: "xiaohongshu",
    sourceId,
    canonicalUrl: canonicalXhsUrl(sourceId),
    title: title.slice(0, 300),
    author: author.slice(0, 120),
    body,
    tags: extractTags(note, body),
    ...(publishedAt ? { publishedAt } : {}),
    sourceKind: sourceType === "video" ? "video" : images.length > 0 ? "image" : "unknown",
    images,
    capturedAt: options.capturedAt ?? new Date().toISOString(),
    warnings,
    extractionMethod: selected ? "initial_state" : "open_graph",
    // Only text from the post data may replace a saved post's text on refresh; a summary fallback never does.
    bodyFromState,
    ...(selected && !stateBody && !pageNotice && hasPostPicture(note) ? { pictureOnly: true } : {})
  };
}
