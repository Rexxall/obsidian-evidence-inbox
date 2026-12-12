import { TFile, type App } from "obsidian";
import type { RemoteImage } from "../types";
import { isAllowedMediaUrl, sanitizeDiagnostic } from "../core/security";
import { joinVaultPath, mediaExtension } from "../core/paths";
import type { HttpGateway } from "./http";
import { isSamplePicture } from "../core/sample";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MEDIA_EXTENSIONS: readonly string[] = ["avif", "gif", "jpg", "png", "webp"];

/** Match the source region's current picture, including a previous collision suffix. */
function embeddedPicture(app: App, embedded: ReadonlySet<string>, stem: string): TFile | undefined {
  for (const path of embedded) {
    if (!path.startsWith(stem)) continue;
    const suffix = path.slice(stem.length).match(/^(?:-\d+)?\.([a-z]+)$/);
    if (!suffix || !MEDIA_EXTENSIONS.includes(suffix[1]!)) continue;
    const file = app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) return file;
  }
}

async function samePicture(app: App, file: TFile, bytes: Uint8Array): Promise<boolean> {
  if (file.stat && file.stat.size !== bytes.length) return false;
  const local = new Uint8Array(await app.vault.readBinary(file));
  if (local.length !== bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (local[i] !== bytes[i]) return false;
  }
  return true;
}

function isSupportedImage(bytes: Uint8Array): boolean {
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));
  return (
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (bytes[0] === 0x89 && ascii(1, 3) === "PNG") ||
    ascii(0, 6) === "GIF87a" ||
    ascii(0, 6) === "GIF89a" ||
    (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") ||
    ascii(4, 8) === "ftypavif" ||
    ascii(4, 8) === "ftypavis"
  );
}

async function ensureFolder(app: App, folderPath: string): Promise<void> {
  const parts = folderPath.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!await app.vault.adapter.exists(current)) await app.vault.createFolder(current);
  }
}

export class MediaDownloader {
  constructor(
    private readonly app: App,
    private readonly http: HttpGateway,
    private readonly mediaFolder: string,
    private readonly signal?: AbortSignal,
    /**
     * The bundled sample: its pictures go only to `<id>-NN.png`, a file already there is never replaced, and it is
     * embedded only when it is one the sample drew (it carries the sample's mark).
     */
    private readonly sample = false,
    /** Paths the existing note already embeds; for the sample they count as its own pictures. */
    private readonly embedded: ReadonlySet<string> = new Set()
  ) {}

  async localize(sourceId: string, images: RemoteImage[], onReplaced?: (oldPath: string) => void): Promise<RemoteImage[]> {
    try {
      await ensureFolder(this.app, this.mediaFolder);
    } catch (error) {
      const reason = `图片目录不可用：${sanitizeDiagnostic(error)}`;
      return images.map((image) => ({ ...image, downloadError: reason }));
    }
    const localized: RemoteImage[] = [];
    for (let index = 0; index < images.length; index += 1) {
      if (this.signal?.aborted) throw new Error("操作已取消。");
      const image = images[index]!;
      if (!isAllowedMediaUrl(image.remoteUrl)) {
        localized.push({ ...image, downloadError: "图片地址不在允许的小红书媒体域名中。" });
        continue;
      }
      if (this.sample) {
        localized.push(await this.localizeSamplePicture(sourceId, index, image));
        continue;
      }
      const stem = joinVaultPath(this.mediaFolder, `${sourceId}-${String(index + 1).padStart(2, "0")}`);
      const saved = embeddedPicture(this.app, this.embedded, stem);
      try {
        const response = await this.http.getBinary(image.remoteUrl, 25_000, "xhs-media", this.signal);
        if (response.status < 200 || response.status >= 300) {
          throw new Error(`HTTP ${response.status}`);
        }
        if (response.arrayBuffer.byteLength === 0 || response.arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
          throw new Error("图片为空或超过 15 MB 限制");
        }
        const contentType = (response.headers["content-type"] ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? "";
        if (contentType && !contentType.startsWith("image/")) throw new Error("响应 MIME 类型不是图片");
        const bytes = new Uint8Array(response.arrayBuffer);
        if (!isSupportedImage(bytes)) throw new Error("响应内容不是受支持的图片格式");
        if (saved && await samePicture(this.app, saved, bytes)) {
          localized.push({ remoteUrl: image.remoteUrl, localPath: saved.path });
          continue;
        }
        const extension = mediaExtension(contentType, image.remoteUrl);
        const path = await this.createPicture(stem, extension, response.arrayBuffer, saved ? 2 : 1);
        if (saved) onReplaced?.(saved.path);
        localized.push({ remoteUrl: image.remoteUrl, localPath: path });
      } catch (error) {
        if (this.signal?.aborted) throw new Error("操作已取消。");
        localized.push(saved ? { remoteUrl: image.remoteUrl, localPath: saved.path }
          : { ...image, downloadError: sanitizeDiagnostic(error) });
      }
    }
    return localized;
  }

  private async createPicture(stem: string, extension: string, data: ArrayBuffer, firstIndex: number): Promise<string> {
    const { vault } = this.app;
    for (let n = firstIndex; ; n++) {
      if (this.signal?.aborted) throw new Error("操作已取消。");
      const path = `${stem}${n === 1 ? "" : `-${n}`}.${extension}`;
      if (vault.getAbstractFileByPath(path) || await vault.adapter.exists(path)) continue;
      try {
        await vault.createBinary(path, data);
        return path;
      } catch (error) {
        // A sync may have claimed the name between the check and creation.
        if (!await vault.adapter.exists(path)) throw error;
      }
    }
  }

  private async localizeSamplePicture(sourceId: string, index: number, image: RemoteImage): Promise<RemoteImage> {
    const path = joinVaultPath(this.mediaFolder, `${sourceId}-${String(index + 1).padStart(2, "0")}.png`);
    const occupied = "示例图片的位置已有别的文件或文件夹，没有覆盖。";
    try {
      const kept = await this.ownSamplePicture(path);
      if (kept !== undefined) return kept ? { remoteUrl: image.remoteUrl, localPath: path } : { ...image, downloadError: occupied };
      const response = await this.http.getBinary(image.remoteUrl, 25_000, "xhs-media", this.signal);
      // Checked again after drawing: a file that arrived meanwhile (a sync, another window) is left alone.
      const arrived = await this.ownSamplePicture(path);
      if (arrived !== undefined) return arrived ? { remoteUrl: image.remoteUrl, localPath: path } : { ...image, downloadError: occupied };
      // Create only: Obsidian refuses to create over a file, so nothing is ever replaced.
      await this.app.vault.createBinary(path, response.arrayBuffer);
      return { remoteUrl: image.remoteUrl, localPath: path };
    } catch (error) {
      if (this.signal?.aborted) throw new Error("操作已取消。");
      return { ...image, downloadError: sanitizeDiagnostic(error) };
    }
  }

  /** undefined: nothing at the path; true: the sample's own picture; false: something else is there. */
  private async ownSamplePicture(path: string): Promise<boolean | undefined> {
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return await isOwnSamplePicture(this.app, existing, this.embedded);
    return await this.app.vault.adapter.exists(path) ? false : undefined;
  }
}

/**
 * A file at a sample picture's path is the sample's when the note already embeds it (older versions drew it without
 * a mark) or when it carries the sample's mark. A file that cannot be read is not reused; it never fails the note.
 */
async function isOwnSamplePicture(app: App, file: TFile, embedded: ReadonlySet<string>): Promise<boolean> {
  if (file.extension !== "png" && !file.path.endsWith(".png")) return false;
  if (embedded.has(file.path)) return true;
  try {
    return isSamplePicture(await app.vault.readBinary(file));
  } catch {
    return false;
  }
}

export async function reuseExistingMedia(
  app: App,
  mediaFolder: string,
  sourceId: string,
  images: RemoteImage[],
  sample = false,
  embedded: ReadonlySet<string> = new Set()
): Promise<{ images: RemoteImage[]; reusedAll: boolean }> {
  const reused: RemoteImage[] = [];
  // The sample's pictures are only its own marked PNGs, never another file with the same name.
  const extensions: readonly string[] = sample ? ["png"] : MEDIA_EXTENSIONS;
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index]!;
    if (!sample) {
      const stem = joinVaultPath(mediaFolder, `${sourceId}-${String(index + 1).padStart(2, "0")}`);
      const saved = embeddedPicture(app, embedded, stem);
      if (saved) {
        reused.push({ ...image, localPath: saved.path });
        continue;
      }
    }
    let localPath: string | undefined;
    for (const extension of extensions) {
      const candidate = joinVaultPath(mediaFolder, `${sourceId}-${String(index + 1).padStart(2, "0")}.${extension}`);
      const existing = app.vault.getAbstractFileByPath(candidate);
      if (existing instanceof TFile && (!sample || await isOwnSamplePicture(app, existing, embedded))) {
        localPath = candidate;
        break;
      }
    }
    reused.push(localPath ? { ...image, localPath } : image);
  }
  return { images: reused, reusedAll: reused.length > 0 && reused.every((image) => Boolean(image.localPath)) };
}
