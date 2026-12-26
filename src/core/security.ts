const XHS_PAGE_HOSTS = new Set([
  "xiaohongshu.com",
  "www.xiaohongshu.com",
  "m.xiaohongshu.com",
  "rednote.com",
  "www.rednote.com",
  "xhslink.com",
  "www.xhslink.com",
  "xhslink.cn",
  "www.xhslink.cn",
  "xhs.cn",
  "www.xhs.cn"
]);
const XHS_SHORT_HOSTS = new Set(["xhslink.com", "www.xhslink.com", "xhslink.cn", "www.xhslink.cn", "xhs.cn", "www.xhs.cn"]);
const XHS_NOTE_PATH_PATTERN = /^\/(?:explore|discovery\/item)\/[0-9a-fA-F]{24}\/?$/;
const XHS_SHORT_PATH_PATTERN = /^\/(?:[a-zA-Z0-9_-]{1,32}\/)?[a-zA-Z0-9_-]{2,128}\/?$/;

const SECRET_KEY_PATTERN = /\b(?:api[_-]?key|x-api-key|key|token|cookie|authorization|a1|web_session)[-_a-z0-9]*\s*[:=]\s*[^\s,;]+/gi;
const SENSITIVE_HEADER_PATTERN = /\b(?:authorization|cookie|set-cookie|x-api-key)\s*[:=]\s*[^\r\n]+/gi;
const SENSITIVE_JSON_PATTERN = /["'](?:authorization|cookie|set-cookie|x-api-key|api[_-]?key|token)["']\s*:\s*["'][^"'\r\n]*["']/gi;
const BARE_KEY_PATTERN = /\bsk-[a-z0-9_-]{8,}\b/gi;
const BEARER_PATTERN = /\bbearer\s+[a-z0-9._~+/-]{8,}/gi;
const URL_QUERY_PATTERN = /(https?:\/\/[^\s?#]+)[?#][^\s]*/gi;

export function isAllowedXhsPageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (
      url.protocol !== "https:" ||
      url.port && url.port !== "443" ||
      url.username ||
      url.password ||
      !XHS_PAGE_HOSTS.has(hostname)
    ) return false;
    return XHS_SHORT_HOSTS.has(hostname) ? XHS_SHORT_PATH_PATTERN.test(url.pathname) : XHS_NOTE_PATH_PATTERN.test(url.pathname);
  } catch {
    return false;
  }
}

const XHS_BLOCK_PATH_PATTERN = /^\/(?:website-login|login|captcha|web-login)(?:\/|$)/i;

/** Text shown when Xiaohongshu sends the request to its login or verification page instead of the post. */
export const PLATFORM_BLOCK_MESSAGE = "小红书没有放行这次匿名访问，转到了登录或验证页";

/**
 * When a redirect lands on Xiaohongshu's own login, error or captcha page, the post was not refused by
 * this plugin but by the platform. Returns a clear message (with the platform's numeric code, if any), else null.
 */
export function platformBlockMessage(value: string): string | null {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || !XHS_PAGE_HOSTS.has(hostname) || XHS_SHORT_HOSTS.has(hostname)) return null;
    if (!XHS_BLOCK_PATH_PATTERN.test(url.pathname)) return null;
    const code = (url.searchParams.get("error_code") ?? "").match(/^\d{1,10}$/)?.[0];
    return `${PLATFORM_BLOCK_MESSAGE}${code ? `（代码 ${code}）` : ""}。插件不登录，也不绕过验证。`;
  } catch {
    return null;
  }
}

export function isAllowedMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port && url.port !== "443" || url.username || url.password) return false;
    const hostname = url.hostname.toLowerCase();
    return (
      hostname === "xhscdn.com" ||
      hostname.endsWith(".xhscdn.com") ||
      hostname === "xiaohongshu.com" ||
      hostname.endsWith(".xiaohongshu.com")
    );
  } catch {
    return false;
  }
}

export function stripUrlSecrets(value: string): string {
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return "unsupported-url";
  }
}

const PAGE_LINK_QUERY = new RegExp(
  `(?<![a-z0-9.-])((?:${[...XHS_PAGE_HOSTS].map((host) => host.replace(/\./g, "\\.")).join("|")})(?::443)?/[a-z0-9/_-]*)\\?(?=[a-z0-9_]+=)[a-z0-9_~.+/=%&;:@*$-]*[a-z0-9_~+/=%&*$-]`, "gi");
const SHARE_PARAMETER = /([?&]|&amp;|%(?:25)*3F|%(?:25)*26)(?:(?:xsec(?:_|%(?:25)*5F)token|web(?:_|%(?:25)*5F)session)(?:=|%(?:25)*3D)(?:(?!%(?:25)*(?:26|23))[a-z0-9_~.+/=%!*$@:-])*(?<![.!:])(&amp;|&|%(?:25)*26)?)+/gi;

/** Post text without the share tokens of links pasted in it: a Xiaohongshu link keeps no query, other links keep the rest. */
export function stripShareSecrets(text: string): string {
  return text
    .replace(PAGE_LINK_QUERY, "$1")
    .replace(SHARE_PARAMETER, (_match, before: string, separator: string | undefined) => {
      const after = separator ?? "";
      // In a link carried inside another link, only a separator of the same encoding continues the inner one.
      const level = (mark: string) => mark.startsWith("%") ? mark.length : 0;
      return after && level(after) === level(before) ? before : after;
    });
}

/** Shown under the AI service title while the address carries credentials. The user decides; nothing is cut off. */
export const AI_ADDRESS_CREDENTIALS = "地址里带有凭据（用户名、密码或参数），会随地址一起存进插件的 data.json。建议把密钥放进钥匙串，再从地址里删掉；保留也能照常使用。";

export const UNSAFE_AI_ADDRESS = "AI 地址必须用 HTTPS，只有本机（localhost、127.0.0.1）可以用 HTTP；没有发送任何内容。";

export function sanitizeDiagnostic(value: unknown, maxLength = 240): string {
  const raw = value instanceof Error
    ? value.message
    : typeof value === "string" ? value : value == null ? "Unknown error" : JSON.stringify(value) ?? "Unknown error";
  const sanitized = raw
    .replace(SENSITIVE_JSON_PATTERN, "[redacted]")
    .replace(SENSITIVE_HEADER_PATTERN, "[redacted]")
    .replace(SECRET_KEY_PATTERN, "[redacted]")
    .replace(BARE_KEY_PATTERN, "[redacted]")
    .replace(BEARER_PATTERN, "Bearer [redacted]")
    .replace(URL_QUERY_PATTERN, "$1")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return (sanitized || "Unknown error").slice(0, maxLength);
}

/**
 * An AI address without the user name, password, query and fragment it may carry: those can be keys, and the model list
 * is saved under the address. Anything else stays as typed, also while the address is still incomplete.
 */
export function withoutUrlCredentials(value: string): string {
  const base = value.replace(/[?#].*$/s, "");
  const scheme = base.match(/^[a-z][a-z0-9+.-]*:\/\//i)?.[0] ?? "";
  const rest = base.slice(scheme.length);
  let parsed: URL | null = null;
  try {
    parsed = new URL(base);
  } catch {
    // Not an address yet, for example "https://name:pass" before its "@".
  }
  if (parsed && !parsed.username && !parsed.password) return base;
  const slash = rest.indexOf("/");
  const at = parsed && slash >= 0 ? rest.slice(0, slash).lastIndexOf("@") : rest.lastIndexOf("@");
  return scheme + rest.slice(at + 1).replace(/^([^/:[]*):(?!\d*(?:\/|$))[^/]*/, "$1");
}

/** The address carries a user name, a password or parameters that may be a key; an API version alone does not count. */
export function hasUrlCredentials(value: string): boolean {
  const base = value.replace(/[?#].*$/s, "");
  if (withoutUrlCredentials(base) !== base) return true;
  return value.slice(base.length).split(/[?#&]/).some((part) => part && !/^api-version=/i.test(part));
}

/** HTTPS, or HTTP to this computer: the only addresses a key and post text may be sent to. */
export function safeAiEndpoint(value: string): URL | null {
  try {
    const url = new URL(value);
    const localHttp = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !localHttp) return null;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}
