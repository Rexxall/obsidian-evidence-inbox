import { isAllowedXhsPageUrl, stripUrlSecrets } from "./security";

const URL_PATTERN = /https?:\/\/[^\s<>"'，。；、）】]+/giu;
const NOTE_PATH_PATTERN = /^\/(?:explore|discovery\/item)\/([0-9a-fA-F]{24})\/?$/;
/** Other places a note is opened from on the web; all of them show the same note as /explore/<id>. */
const ALIAS_NOTE_PATH_PATTERN = /^\/(?:user\/profile\/[0-9a-zA-Z]{1,64}|search_result)\/([0-9a-fA-F]{24})\/?$/;
const NOTE_HOSTS = new Set(["xiaohongshu.com", "www.xiaohongshu.com", "m.xiaohongshu.com", "rednote.com", "www.rednote.com"]);

/** Rewrites a note opened from a profile or search page to its /explore/<id> form, keeping the share query. */
export function normalizeNotePath(value: string): string {
  try {
    const url = new URL(value);
    if (!NOTE_HOSTS.has(url.hostname.toLowerCase())) return value;
    const match = url.pathname.match(ALIAS_NOTE_PATH_PATTERN);
    if (!match) return value;
    url.pathname = `/explore/${match[1]}`;
    return url.toString();
  } catch {
    return value;
  }
}

export interface ParsedShareUrls {
  urls: string[];
  rejected: string[];
  truncated: boolean;
}

function trimTrailingPunctuation(value: string): string {
  return value.replace(/[),.;!?，。；！？、）】》」』]+$/u, "");
}

export function extractShareUrls(input: string, maxItems = 10): ParsedShareUrls {
  const seen = new Set<string>();
  const urls: string[] = [];
  const rejected: string[] = [];
  const matches = input.match(URL_PATTERN) ?? [];

  for (const match of matches) {
    // Older share texts use http:// short links; the page is always fetched over https.
    const candidate = normalizeNotePath(trimTrailingPunctuation(match).replace(/^http:\/\//i, "https://"));
    if (!isAllowedXhsPageUrl(candidate)) {
      rejected.push(stripUrlSecrets(candidate));
      continue;
    }
    let normalized: string;
    try {
      const parsed = new URL(candidate);
      parsed.hash = "";
      normalized = parsed.toString();
    } catch {
      rejected.push("unsupported-url");
      continue;
    }
    const noteId = extractNoteIdFromUrl(normalized);
    const dedupeKey = noteId ? `note:${noteId.toLowerCase()}` : stripUrlSecrets(normalized);
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      urls.push(normalized);
    }
  }

  return {
    urls: urls.slice(0, maxItems),
    rejected,
    truncated: urls.length > maxItems
  };
}

export function extractNoteIdFromUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const match = url.pathname.match(NOTE_PATH_PATTERN);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function canonicalXhsUrl(noteId: string): string {
  return `https://www.xiaohongshu.com/explore/${encodeURIComponent(noteId)}`;
}

export type ShareSlipKind = "note" | "short" | "duplicate" | "over-limit" | "not-a-note" | "other-site" | "no-link";

export interface ShareSlip {
  kind: ShareSlipKind;
  /** Short text that identifies the link: the note ID, or the host and path start. */
  label: string;
  /** Why it will not be previewed; empty for links that will. */
  reason: string;
}

export interface ShareSlips {
  slips: ShareSlip[];
  /** How many links Preview will read, the same count extractShareUrls returns. */
  ready: number;
}

const XHS_HOST_PATTERN = /(^|\.)(xiaohongshu\.com|rednote\.com|xhslink\.com|xhslink\.cn|xhs\.cn)$/i;

function shortLabel(url: URL): string {
  const path = url.pathname.length > 18 ? `${url.pathname.slice(0, 17)}…` : url.pathname;
  return `${url.hostname.replace(/^www\./, "")}${path === "/" ? "" : path}`;
}

/** Why a Xiaohongshu address that is not a single note cannot be imported, in the user's terms. */
function notANoteReason(url: URL): string {
  const path = url.pathname.toLowerCase();
  if (path.startsWith("/user/profile")) return "这是个人主页，请复制单篇笔记的分享链接";
  if (path.startsWith("/board") || path.includes("/collect")) return "这是专辑或收藏夹，请逐篇复制分享链接";
  if (path.startsWith("/search_result") || path.startsWith("/search")) return "这是搜索页，请打开一篇笔记再复制";
  if (path === "/" || path.startsWith("/explore") && !/[0-9a-f]{24}/i.test(path)) return "这是首页或发现页，请打开一篇笔记再复制";
  return "不是单篇笔记的链接";
}

/**
 * One slip per link found in the paste box, in order, so the window can say before any request
 * which links Preview will read and why the others are left out. Pure and cheap: runs on every input.
 */
export function classifyShareInput(input: string, maxItems = 10): ShareSlips {
  const slips: ShareSlip[] = [];
  const seen = new Set<string>();
  const leftOut = new Set<string>();
  let ready = 0;
  const matches = input.match(URL_PATTERN) ?? [];
  for (const match of matches) {
    const candidate = normalizeNotePath(trimTrailingPunctuation(match).replace(/^http:\/\//i, "https://"));
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      slips.push({ kind: "other-site", label: match.slice(0, 32), reason: "看不懂这个链接" });
      continue;
    }
    if (!isAllowedXhsPageUrl(candidate)) {
      const xhs = XHS_HOST_PATTERN.test(url.hostname);
      slips.push(xhs
        ? { kind: "not-a-note", label: shortLabel(url), reason: notANoteReason(url) }
        : { kind: "other-site", label: shortLabel(url), reason: "不是小红书链接" });
      continue;
    }
    url.hash = "";
    const noteId = extractNoteIdFromUrl(url.toString());
    const key = noteId ? `note:${noteId.toLowerCase()}` : stripUrlSecrets(url.toString());
    const label = noteId ? `笔记 ${noteId.slice(0, 6)}…${noteId.slice(-4)}` : shortLabel(url);
    const overLimit: ShareSlip = { kind: "over-limit", label, reason: `一次最多 ${maxItems} 条，这条请下一批再导` };
    if (seen.has(key)) {
      // A repeat of a link left out of this batch is not read at all.
      slips.push(leftOut.has(key) ? overLimit : { kind: "duplicate", label, reason: "和上面重复，只读一次" });
      continue;
    }
    seen.add(key);
    if (ready >= maxItems) {
      leftOut.add(key);
      slips.push(overLimit);
      continue;
    }
    ready += 1;
    slips.push({ kind: noteId ? "note" : "short", label, reason: "" });
  }
  if (!slips.length && input.trim()) slips.push({ kind: "no-link", label: "", reason: "没找到链接：请粘贴分享文本或以 https:// 开头的链接" });
  return { slips, ready };
}
