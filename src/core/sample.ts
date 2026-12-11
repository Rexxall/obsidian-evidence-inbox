import type { HttpBinaryResponse, HttpGateway, HttpTextResponse } from "../network/http";
import { canonicalXhsUrl } from "./urls";

/** A made-up post for trying the plugin without a reachable link: fictional author, text and pictures, never fetched. */
export const SAMPLE_NOTE_ID = "000000000000000000000001";
export const SAMPLE_URL = canonicalXhsUrl(SAMPLE_NOTE_ID);
/** Addresses on the media host so the sample goes through the normal image checks; answered from memory. */
export const SAMPLE_IMAGE_URLS = [1, 2].map((index) => `https://sns-webpic-qc.xhscdn.com/evidence-inbox-sample/${index}.png`);

const SAMPLE_NOTE = {
  id: SAMPLE_NOTE_ID,
  title: "示例：复习间隔改成 1-3-7 天后的四周记录",
  desc: [
    "这是 Evidence Inbox 自带的示例笔记，作者和内容都是虚构的。",
    "",
    "上个月把背单词的复习从每天一遍改成第 1、3、7 天各一遍，记了四周：",
    "1. 每天花的时间从 40 分钟降到 25 分钟左右；",
    "2. 第四周抽查 100 个旧词，记得 82 个，之前大约 70 个；",
    "3. 第 7 天那一轮最容易漏，要提前设提醒。",
    "",
    "只是一个人的记录，样本很小。想试的话先跑两周，看看自己的数字。",
    "#学习方法 #复习计划"
  ].join("\n"),
  user: { nickname: "林间小记（示例）" },
  tagList: [{ name: "示例" }],
  imageList: SAMPLE_IMAGE_URLS.map((url) => ({ urlDefault: url })),
  time: 1764979200000,
  type: "normal"
};

/** Shaped like a public note page, so the sample goes through the same parser as a real link. */
export const SAMPLE_PAGE_HTML = `<!doctype html><html><head><title>${SAMPLE_NOTE.title} - 小红书</title></head><body>
<script>window.__INITIAL_STATE__=${JSON.stringify({ note: { noteDetailMap: { [SAMPLE_NOTE_ID]: { note: SAMPLE_NOTE } } } })};</script>
</body></html>`;

/** Written into each sample picture, so the plugin can tell its own picture from a file of the user's at the same path. */
const SAMPLE_PNG_KEYWORD = "Software";
const SAMPLE_PNG_TEXT = "Evidence Inbox sample picture";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Adds a tEXt chunk right after IHDR; the picture itself is unchanged. */
function markSamplePng(buffer: ArrayBuffer): ArrayBuffer {
  const png = new Uint8Array(buffer);
  const ihdrEnd = 8 + 4 + 4 + 13 + 4;
  const data = new TextEncoder().encode(`${SAMPLE_PNG_KEYWORD}\0${SAMPLE_PNG_TEXT}`);
  const typeAndData = new Uint8Array(4 + data.length);
  typeAndData.set(new TextEncoder().encode("tEXt"), 0);
  typeAndData.set(data, 4);
  const chunk = new Uint8Array(4 + typeAndData.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(typeAndData, 4);
  view.setUint32(4 + typeAndData.length, crc32(typeAndData));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out.buffer;
}

/** A PNG the sample drew: it carries the sample's mark. */
export function isSamplePicture(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return false;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 256));
  return head.includes(`tEXt${SAMPLE_PNG_KEYWORD}\0${SAMPLE_PNG_TEXT}`);
}

/** A valid 1×1 PNG, used where no canvas is available (tests). */
const FALLBACK_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

/**
 * Draws the sample's two pictures on a canvas: the 1-3-7 schedule and the before/after recall count.
 * Made at runtime so the bundle carries no image; plain paper and ink so they read in light and dark themes.
 */
async function drawSamplePicture(index: number): Promise<ArrayBuffer> {
  if (typeof createEl !== "function") return FALLBACK_PNG.slice().buffer;
  const canvas = createEl("canvas");
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) return FALLBACK_PNG.slice().buffer;
  const ink = "#24302a";
  const green = "#3f6b45";
  ctx.fillStyle = "#f3efe6";
  ctx.fillRect(0, 0, 900, 1200);
  ctx.fillStyle = ink;
  ctx.font = "600 52px -apple-system, 'PingFang SC', sans-serif";
  ctx.fillText(index === 1 ? "复习排在第几天" : "四周后抽查 100 个旧词", 80, 160);
  ctx.font = "32px -apple-system, 'PingFang SC', sans-serif";
  ctx.fillStyle = "#6b6a63";
  ctx.fillText("示例图片 · 虚构数据", 80, 220);
  if (index === 1) {
    const days = [1, 3, 7];
    for (let day = 1; day <= 8; day += 1) {
      const x = 80 + (day - 1) * 96;
      const on = days.includes(day);
      ctx.fillStyle = on ? green : "#ddd8cc";
      ctx.beginPath();
      ctx.arc(x + 36, 520, on ? 36 : 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = on ? ink : "#9a978d";
      ctx.font = `${on ? "600 " : ""}34px Georgia, serif`;
      ctx.fillText(String(day), x + 26, 620);
    }
    ctx.fillStyle = ink;
    ctx.font = "40px -apple-system, 'PingFang SC', sans-serif";
    ctx.fillText("每天 40 分钟 → 25 分钟", 80, 820);
  } else {
    const bars: Array<[string, number]> = [["之前", 70], ["四周后", 82]];
    bars.forEach(([label, value], bar) => {
      const x = 160 + bar * 320;
      const height = value * 7;
      ctx.fillStyle = bar === 1 ? green : "#b9b4a7";
      ctx.fillRect(x, 1000 - height, 200, height);
      ctx.fillStyle = ink;
      ctx.font = "italic 700 72px Didot, Georgia, serif";
      ctx.fillText(String(value), x + 50, 1000 - height - 30);
      ctx.font = "36px -apple-system, 'PingFang SC', sans-serif";
      ctx.fillText(label, x + 50, 1070);
    });
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? await blob.arrayBuffer() : FALLBACK_PNG.slice().buffer;
}

/** Answers only the sample page and its pictures from memory; any other request fails before it reaches the network. */
export class SampleHttpGateway implements HttpGateway {
  getText(url: string): Promise<HttpTextResponse> {
    if (url !== SAMPLE_URL) return Promise.reject(new Error("示例模式不联网。"));
    return Promise.resolve({ status: 200, headers: { "content-type": "text/html" }, text: SAMPLE_PAGE_HTML });
  }

  async getBinary(url: string): Promise<HttpBinaryResponse> {
    const index = SAMPLE_IMAGE_URLS.indexOf(url);
    if (index < 0) throw new Error("示例模式不联网。");
    return { status: 200, headers: { "content-type": "image/png" }, arrayBuffer: markSamplePng(await drawSamplePicture(index + 1)) };
  }

  postJson(): Promise<HttpTextResponse> {
    return Promise.reject(new Error("示例模式不联网。"));
  }
}
