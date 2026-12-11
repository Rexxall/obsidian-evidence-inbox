// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
const FORBIDDEN_FILENAME = /[\\/:*?"<>|[\]#^\u0000-\u001f\u007f]/g;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
const FORBIDDEN_VAULT_PART = /[[\]|#^\u0000-\u001f\u007f]/;

/** Hidden top-level folders (the vault's config folder among them) are refused: Obsidian does not index them. */
export function normalizeVaultFolder(value: string, fallback: string, configDir?: string): string {
  const parts = value
    .replace(/\\/g, "/")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  if (
    parts.length === 0 ||
    parts.some((part) => part === "." || part === "..") ||
    parts.some((part) => FORBIDDEN_VAULT_PART.test(part)) ||
    parts[0]?.startsWith(".") === true ||
    (configDir !== undefined && parts[0]?.toLowerCase() === configDir.replace(/^\/+|\/+$/g, "").toLowerCase())
  ) {
    return fallback;
  }
  return parts.join("/");
}

export function safeFilename(value: string, fallback = "未命名", maxLength = 80): string {
  const cleaned = value
    .normalize("NFC")
    .replace(FORBIDDEN_FILENAME, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .replace(/^\.+/g, "")
    .trim();
  const name = [...(cleaned || fallback)].slice(0, maxLength).join("");
  // Windows refuses device names (CON, NUL, COM1…) as file names, with or without an extension.
  const stem = name.split(".")[0]!.trim();
  return WINDOWS_DEVICE.test(stem) ? `${stem}_${name.slice(name.split(".")[0]!.length)}` : name;
}

/**
 * The post title is the file name, so the note's title reads like the post. Duplicates are found by
 * `evidence_source_id`, not by name; two different posts with the same title get "-2" from the writer.
 */
export function stableNoteFilename(title: string, sourceId: string): string {
  const fallback = `小红书笔记 ${safeFilename(sourceId, "source", 24).slice(-6)}`;
  return `${safeFilename(title, fallback, 72)}.md`;
}

export function joinVaultPath(...parts: string[]): string {
  return parts
    .flatMap((part) => part.replace(/\\/g, "/").split("/"))
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");
}

export function mediaExtension(contentType: string, remoteUrl: string): string {
  const normalizedType = contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const typeMap: Record<string, string> = {
    "image/avif": "avif",
    "image/gif": "gif",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
  };
  if (typeMap[normalizedType]) return typeMap[normalizedType];
  try {
    const extension = new URL(remoteUrl).pathname.match(/\.([a-zA-Z0-9]{2,5})$/)?.[1]?.toLowerCase();
    if (extension && ["avif", "gif", "jpeg", "jpg", "png", "webp"].includes(extension)) {
      return extension === "jpeg" ? "jpg" : extension;
    }
  } catch {
    // The URL was validated before this helper is called; fall back conservatively.
  }
  return "jpg";
}

/** "Evidence Inbox/小红书/某条.md" → "小红书/": the last folder only, so the line stays short. */
/** The folder a file goes into, from the vault root, so the preview names the place it really lands. */
export function folderOf(path: string, root = "库根目录"): string {
  const parts = path.split("/").slice(0, -1);
  if (!parts.length) return root;
  return `${parts.join("/")}/`;
}
