import type { HttpBinaryResponse, HttpGateway, HttpTextResponse } from "../network/http";
import { canonicalXhsUrl } from "./urls";

/** A made-up post for trying the plugin without a reachable link: fictional author and text, no images, never fetched. */
export const SAMPLE_NOTE_ID = "000000000000000000000001";
export const SAMPLE_URL = canonicalXhsUrl(SAMPLE_NOTE_ID);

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
  time: 1764979200000,
  type: "normal"
};

/** Shaped like a public note page, so the sample goes through the same parser as a real link. */
export const SAMPLE_PAGE_HTML = `<!doctype html><html><head><title>${SAMPLE_NOTE.title} - 小红书</title></head><body>
<script>window.__INITIAL_STATE__=${JSON.stringify({ note: { noteDetailMap: { [SAMPLE_NOTE_ID]: { note: SAMPLE_NOTE } } } })};</script>
</body></html>`;

/** Answers only the sample page from memory; any other request fails before it reaches the network. */
export class SampleHttpGateway implements HttpGateway {
  getText(url: string): Promise<HttpTextResponse> {
    if (url !== SAMPLE_URL) return Promise.reject(new Error("示例模式不联网。"));
    return Promise.resolve({ status: 200, headers: { "content-type": "text/html" }, text: SAMPLE_PAGE_HTML });
  }

  getBinary(): Promise<HttpBinaryResponse> {
    return Promise.reject(new Error("示例模式不联网。"));
  }

  postJson(): Promise<HttpTextResponse> {
    return Promise.reject(new Error("示例模式不联网。"));
  }
}
