import { getLanguage } from "obsidian";
import type { ImportResult, KnowledgeTemplateId } from "../types";
import type { ShareSlip } from "../core/urls";

/**
 * Words on the plugin's own controls follow Obsidian's language: Chinese, Japanese, or English for
 * everything else. The notes it writes, the import report and the settings stay in Chinese, so a
 * vault's notes do not change language with the app.
 */
export type Lang = "zh" | "ja" | "en";

export function currentLang(): Lang {
  const code = (getLanguage() || "en").toLowerCase();
  if (code.startsWith("zh")) return "zh";
  if (code.startsWith("ja")) return "ja";
  return "en";
}

type Words = Record<Lang, string>;

const W = {
  ribbon: { zh: "导入小红书笔记", ja: "小紅書のノートを取り込む", en: "Import Xiaohongshu posts" },
  cmdImport: { zh: "导入小红书公开链接", ja: "小紅書の公開リンクを取り込む", en: "Import public Xiaohongshu links" },
  cmdGuide: { zh: "打开快速开始说明", ja: "クイックスタートを開く", en: "Open the quick start guide" },
  dataUnreadable: { zh: "读不出设置文件（data.json），暂时用默认设置。覆盖它之前会先留一份副本。", ja: "設定ファイル（data.json）を読み込めないため、初期設定で動いています。上書きする前にコピーを残します。", en: "Evidence Inbox could not read its settings file (data.json) and runs on the default settings. A copy is kept before anything is saved over it." },
  addressCredentials: { zh: "AI 地址里带有凭据，建议把密钥放进钥匙串。地址没有改动，照常能用。", ja: "AI のアドレスに認証情報が含まれています。キーはキーチェーンに保存することをおすすめします。アドレスは変更しておらず、そのまま使えます。", en: "The AI address carries credentials; the Keychain is a better place for the key. The address was not changed and keeps working." },
  dataNotSaved: { zh: "没有保存：设置文件（data.json）既读不出，也无法复制。", ja: "保存していません。設定ファイル（data.json）を読み込むこともコピーすることもできません。", en: "Not saved: the settings file (data.json) can be neither read nor copied." },
  dataBack: { zh: "设置文件又能读取了，已恢复原来的设置。刚才的改动请再做一次。", ja: "設定ファイルを再び読み込めました。保存済みの設定に戻したので、直前の変更をもう一度行ってください。", en: "The settings file can be read again. Your saved settings are back; please make your last change once more." },
  dataCopied: { zh: "读不出的设置文件已另存为：", ja: "読み込めなかった設定ファイルの保存先：", en: "The unreadable settings file was kept as:" },
  alreadyOpen: { zh: "导入窗口已经开着，请先完成当前操作。", ja: "取り込みウィンドウはすでに開いています。今の操作を先に終えてください。", en: "The import window is already open. Finish what it is doing first." },
  busyClose: { zh: "当前操作仍在进行；完成后即可关闭窗口。", ja: "処理中です。終わるとウィンドウを閉じられます。", en: "Still working; the window can close once this finishes." },
  title: { zh: "导入小红书公开笔记", ja: "小紅書の公開ノートを取り込む", en: "Import public Xiaohongshu posts" },
  lead: { zh: "粘贴分享文本或 1–10 条链接，每行一条。", ja: "共有テキストか 1〜10 件のリンクを 1 行に 1 件ずつ貼り付けます。", en: "Paste the share text, or 1–10 links, one per line." },
  placeholder: { zh: "粘贴小红书分享文本或链接，每行一条……", ja: "小紅書の共有テキストかリンクを 1 行に 1 件ずつ……", en: "Paste Xiaohongshu share text or links, one per line…" },
  inputFoot: { zh: "预览阶段不会写入 Vault · 不登录账号，不读收藏", ja: "プレビューでは保管庫に書き込みません · ログインせず、お気に入りも読みません", en: "Preview writes nothing to the vault · No sign-in, no saved posts read" },
  guide: { zh: "使用说明", ja: "使い方", en: "How it works" },
  sample: { zh: "用示例试试", ja: "サンプルで試す", en: "Try the sample" },
  preview: { zh: "预览", ja: "プレビュー", en: "Preview" },
  shortLink: { zh: "短链 · 预览时展开", ja: "短縮リンク · プレビュー時に展開", en: "Short link · expanded on preview" },
  readable: { zh: "可预览", ja: "プレビューできます", en: "Ready to preview" },
  stepPaste: { zh: "粘贴", ja: "貼り付け", en: "Paste" },
  stepPreview: { zh: "预览", ja: "プレビュー", en: "Preview" },
  stepImport: { zh: "导入", ja: "取り込み", en: "Import" },
  noLinks: { zh: "没有找到受支持的小红书链接。", ja: "対応している小紅書のリンクが見つかりません。", en: "No supported Xiaohongshu link found." },
  reading: { zh: "正在读取公开页面", ja: "公開ページを読み込み中", en: "Reading the public pages" },
  saving: { zh: "正在保存", ja: "保存中", en: "Saving" },
  previewCancelled: { zh: "已取消预览。", ja: "プレビューを中止しました。", en: "Preview cancelled." },
  working: { zh: "正在处理", ja: "処理中", en: "Working" },
  cancelFoot: { zh: "已完成的条目会保留，尚未开始的条目停止。", ja: "終わった項目は残り、まだの項目はそこで止まります。", en: "Finished items stay; the ones not started yet stop." },
  cancel: { zh: "取消", ja: "中止", en: "Cancel" },
  checkTitle: { zh: "核对后再导入", ja: "確認してから取り込む", en: "Check, then import" },
  previewNoWrite: { zh: "预览阶段不会写入 Vault", ja: "プレビューでは保管庫に書き込みません", en: "Preview writes nothing to the vault" },
  card: { zh: "知识卡", ja: "ナレッジカード", en: "Knowledge card" },
  localize: { zh: "本地化图片", ja: "画像を保管庫に保存", en: "Save pictures in the vault" },
  localizeDesc: { zh: "下载失败时保留本地旧图，没有旧图则保留远程链接，并把该条标为部分完成。", ja: "ダウンロードに失敗した場合は保存済みの画像を残し、なければ元のリンクを残します。その項目は「一部完了」と表示されます。", en: "If a download fails, the note keeps the previous local copy or, if none exists, the web link. The item is marked partly done." },
  ai: { zh: "用 AI 生成知识卡", ja: "AI でナレッジカードを作る", en: "Write the knowledge card with AI" },
  aiSample: { zh: "示例不调用 AI。", ja: "サンプルでは AI を使いません。", en: "The sample does not use AI." },
  aiReady: { zh: "会把标题、作者、标签、正文和设置中的“我的当前目标”发送到所选 AI 服务；图片不发送。", ja: "タイトル、作者、タグ、本文と、設定の「我的当前目标」を選んだ AI サービスに送ります。画像は送りません。", en: "Sends the title, author, tags, text and the “我的当前目标” (current goal) setting to the AI service you chose; pictures are not sent." },
  aiOff: { zh: "AI 默认关闭。需要先在插件设置中启用，并在“AI 服务”里选好服务商、密钥和模型；自填的地址要用 HTTPS（本机除外）。", ja: "AI は既定でオフです。プラグイン設定で有効にし、「AI 服务」でサービス、キー、モデルを選んでください。自分で入れるアドレスは HTTPS が必要です（この PC を除く）。", en: "AI is off by default. Turn it on in the plugin settings and pick a provider, key and model under “AI 服务” (AI service). An address you enter must use HTTPS, except on this computer." },
  noBreak: { zh: "某一条失败不会中断其余项目。", ja: "1 件が失敗しても、ほかの項目は続けます。", en: "One failure does not stop the rest." },
  back: { zh: "返回修改", ja: "戻って直す", en: "Back" },
  cannotPreview: { zh: "无法预览", ja: "プレビューできません", en: "Cannot preview" },
  pictures: { zh: "图", ja: "枚", en: "pics" },
  video: { zh: " · 视频", ja: " · 動画", en: " · video" },
  imagePost: { zh: " · 图文", ja: " · 画像投稿", en: " · picture post" },
  noBody: { zh: "未提取到正文", ja: "本文を取り出せませんでした", en: "No text found" },
  root: { zh: "库根目录", ja: "保管庫のルート", en: "the vault root" },
  updateNote: { zh: "只刷新来源区；你在来源区加的高亮和块编号跟着原句保留，原句不在了就把旧原文留在来源区下面。现有知识卡、“我的笔记”和其他用户内容保持原样。知识卡与 AI 选项只对新笔记生效。", ja: "出典の欄だけを更新します。出典の欄に付けたハイライトとブロック ID は同じ文に残し、その文がなくなったときは以前の本文を欄の下に残します。既存のナレッジカード、「我的笔记」、ほかの書き込みはそのままです。カードと AI の設定は新しいノートだけに効きます。", en: "Only the source block is refreshed. Highlights and block IDs you added there stay on the same text; if that text is gone, the earlier text is kept below the block. The existing knowledge card, “我的笔记” (my notes) and anything else you wrote stay as they are. The card and AI options apply to new notes only." },
  conflictNote: { zh: "该同源笔记的来源区标记缺失、位置不对，或笔记里另有引用的标记，本次不会下载图片、调用 AI 或修改文件。", ja: "同じ投稿のノートで出典欄の印が見つからないか、位置が違うか、ノートの別の場所に引用されているため、今回は画像の保存、AI、ファイルの変更をしません。", en: "A note from the same post has its source markers missing, moved, or quoted elsewhere in the note, so this run downloads no pictures, calls no AI and changes no file." },
  pillBatchDup: { zh: "批内重复，已排除", ja: "この中で重複、除外", en: "Repeated here, left out" },
  pillUpdate: { zh: "将安全更新", ja: "安全に更新", en: "Safe update" },
  pillSkip: { zh: "将跳过", ja: "スキップ", en: "Will skip" },
  summaryOnlyNote: { zh: "这次没读到帖子正文（可能是纯图帖、只有摘要，或登录、删除、错误页）；已存的笔记、原文和图片都不会改动。", ja: "今回は投稿の本文が取れません（画像だけの投稿、概要だけ、ログイン・削除・エラーのページなど）。保存済みのノート、本文、画像は変えません。", en: "No post text came back this time (a picture-only post, a summary only, or a sign-in, deleted or error page). The saved note, its text and pictures will not be changed." },
  pillConflict: { zh: "同源冲突，已保护", ja: "同じ投稿と衝突、保護", en: "Clash, kept safe" },
  pillNew: { zh: "新建", ja: "新規", en: "New" },
  importCancelled: { zh: "已取消；已经完成的条目不会回滚。", ja: "中止しました。終わった項目は元に戻しません。", en: "Cancelled; finished items are not rolled back." },
  results: { zh: "导入结果", ja: "取り込み結果", en: "Import results" },
  openNote: { zh: "打开笔记", ja: "ノートを開く", en: "Open note" },
  reportFoot: { zh: "每次导入都会写一份报告。", ja: "取り込みごとにレポートを書きます。", en: "Each import writes a report." },
  openReport: { zh: "打开导入报告", ja: "取り込みレポートを開く", en: "Open the import report" },
  retry: { zh: "重试失败项", ja: "失敗した項目をやり直す", en: "Retry failed items" },
  done: { zh: "完成", ja: "完了", en: "Done" },
  guideTitle: { zh: "从来源到行动", ja: "出典から行動へ", en: "From source to action" },
  guideLead: { zh: "粘贴公开的小红书笔记链接，先预览，再保存原文与图片，最后选择是否生成待核验的知识卡。", ja: "公開されている小紅書のノートのリンクを貼り、プレビューしてから本文と画像を保存し、最後に確認用のナレッジカードを作るかを選びます。", en: "Paste links to public Xiaohongshu posts, preview them, save the text and pictures, then choose whether to add a knowledge card to check later." },
  guide1: { zh: "复制 1–10 条公开笔记的分享文本或链接。", ja: "公開ノート 1〜10 件の共有テキストかリンクをコピーします。", en: "Copy the share text or links of 1–10 public posts." },
  guide2: { zh: "点击预览，核对标题、作者、图片数量、重复状态和目标路径。", ja: "プレビューを押し、タイトル、作者、画像の数、重複、保存先を確かめます。", en: "Click Preview and check the title, author, number of pictures, duplicates and where each will be saved." },
  guide3: { zh: "选择仅归档、研究证据卡、日本行动卡或创作者洞察卡。", ja: "保存のみ、研究エビデンス、日本での行動、クリエイター向けのどれかを選びます。", en: "Pick archive only, a research evidence card, a Japan action card or a creator insight card." },
  guide4: { zh: "确认导入；某一条失败不会中断其余项目。", ja: "取り込みます。1 件が失敗しても、ほかは続けます。", en: "Import. One failure does not stop the rest." },
  guide5: { zh: "长任务可点“取消”；已完成的条目保留，尚未开始的条目停止。", ja: "長くかかるときは「中止」できます。終わった項目は残り、まだの項目は止まります。", en: "Long runs can be cancelled; finished items stay and the rest stop." },
  guideBounds: { zh: "边界：只在你点“预览”或“导入”时联网。不登录账号，不读取收藏/点赞，不处理验证码，不绕过平台限制。只归档你主动提交且有权保存的内容。", ja: "通信するのは「プレビュー」か「取り込み」を押したときだけです。ログインせず、お気に入りやいいねは読まず、認証コードを扱わず、サイトの制限を回避しません。保存するのは、あなたが貼った、保存してよい内容だけです。", en: "It goes online only when you click Preview or Import. No sign-in, no saved or liked posts read, no captchas, no getting around the site's limits. It keeps only what you paste and have the right to save." },
  later: { zh: "稍后再说", ja: "あとで", en: "Later" },
  start: { zh: "开始导入", ja: "取り込みを始める", en: "Start importing" },
  uiNote: { zh: "", ja: "保存されるノート、取り込みレポート、設定は中国語です。", en: "Saved notes, the import report and the settings are in Chinese." }
} satisfies Record<string, Words>;

const OUTCOMES: Record<ImportResult["outcome"], Words> = {
  created: { zh: "已新建", ja: "新規作成", en: "Created" },
  updated: { zh: "已更新", ja: "更新", en: "Updated" },
  partial: { zh: "部分完成", ja: "一部完了", en: "Partly done" },
  skipped: { zh: "已跳过", ja: "スキップ", en: "Skipped" },
  failed: { zh: "失败", ja: "失敗", en: "Failed" }
};

const TEMPLATES: Record<KnowledgeTemplateId, { label: Words; description: Words }> = {
  raw: {
    label: { zh: "仅原始归档", ja: "保存のみ", en: "Archive only" },
    description: { zh: "保存来源、正文和图片，不生成知识卡。", ja: "出典、本文、画像を保存し、カードは作りません。", en: "Saves the source, text and pictures; no knowledge card." }
  },
  research: {
    label: { zh: "研究证据卡", ja: "研究エビデンスカード", en: "Research evidence card" },
    description: { zh: "提取研究问题、方法、样本、结论、局限和证据等级。", ja: "研究の問い、方法、サンプル、結論、限界、エビデンスの水準を取り出します。", en: "Question, method, sample, conclusion, limits and level of evidence." }
  },
  japan: {
    label: { zh: "日本行动卡", ja: "日本での行動カード", en: "Japan action card" },
    description: { zh: "整理名称、地点、价格、预约、截止日期和核验状态。", ja: "名前、場所、料金、予約、締め切り、確認状況をまとめます。", en: "Name, place, price, booking, deadline and whether it is checked." }
  },
  creator: {
    label: { zh: "创作者洞察卡", ja: "クリエイター向けカード", en: "Creator insight card" },
    description: { zh: "提取用户痛点、选题价值、产品机会和内容素材。", ja: "ユーザーの悩み、題材の価値、製品の機会、使える素材を取り出します。", en: "Pain points, topic value, product ideas and reusable material." }
  }
};

export class Strings {
  constructor(readonly lang: Lang = currentLang()) {}

  t(key: keyof typeof W): string {
    return W[key][this.lang];
  }

  outcome(outcome: ImportResult["outcome"]): string {
    return OUTCOMES[outcome][this.lang];
  }

  templateLabel(id: KnowledgeTemplateId, fallback: string): string {
    return TEMPLATES[id]?.label[this.lang] ?? fallback;
  }

  templateDescription(id: KnowledgeTemplateId, fallback: string): string {
    return TEMPLATES[id]?.description[this.lang] ?? fallback;
  }

  previewCount(n: number): string {
    return this.lang === "zh" ? `预览 ${n} 条` : this.lang === "ja" ? `${n} 件をプレビュー` : `Preview ${n}`;
  }

  importCount(n: number): string {
    return this.lang === "zh" ? `导入 ${n} 条` : this.lang === "ja" ? `${n} 件を取り込む` : `Import ${n}`;
  }

  clipboard(n: number): string {
    return this.lang === "zh" ? `剪贴板里有 ${n} 条小红书链接 · 填入` : this.lang === "ja" ? `クリップボードに小紅書のリンクが ${n} 件 · 貼り付ける` : `${n} Xiaohongshu ${n === 1 ? "link" : "links"} on the clipboard · Paste`;
  }

  ignored(n: number): string {
    return this.lang === "zh" ? `已忽略 ${n} 条不能导入的链接。` : this.lang === "ja" ? `取り込めないリンク ${n} 件を無視しました。` : `Ignored ${n} ${n === 1 ? "link" : "links"} that cannot be imported.`;
  }

  truncated(n: number): string {
    return this.lang === "zh" ? `本批只预览前 ${n} 条唯一链接。` : this.lang === "ja" ? `今回は最初の ${n} 件だけをプレビューします。` : `This batch previews only the first ${n} distinct links.`;
  }

  previewFailed(reason: string): string {
    return this.lang === "zh" ? `预览失败：${reason}` : this.lang === "ja" ? `プレビューに失敗しました：${reason}` : `Preview failed: ${reason}`;
  }

  importFailed(reason: string): string {
    return this.lang === "zh" ? `导入未完成：${reason}` : this.lang === "ja" ? `取り込みが終わりませんでした：${reason}` : `Import did not finish: ${reason}`;
  }

  /** "可选 2 条 · 已排除重复/冲突 0 条 · 无法预览 1 条" as parts, so the numbers can be set in bold. */
  summary(selectable: number, excluded: number, failures: number, skipped = 0): Array<string | number> {
    const skip = (parts: Array<string | number>) => skipped ? parts : [];
    if (this.lang === "zh") return ["可选 ", selectable, " 条 · 已排除重复/冲突 ", excluded, " 条 · ", ...skip(["没读到正文将跳过 ", skipped, " 条 · "]), "无法预览 ", failures, " 条"];
    if (this.lang === "ja") return ["選べる ", selectable, " 件 · 重複・衝突で除外 ", excluded, " 件 · ", ...skip(["本文なしでスキップ ", skipped, " 件 · "]), "プレビュー不可 ", failures, " 件"];
    return ["", selectable, " to choose · ", excluded, " left out as duplicates or clashes · ", ...skip(["", skipped, " will skip (no post text) · "]), failures, " could not be previewed"];
  }

  /** Warnings in the results, joined once in the window's language; each keeps its own closing stop. */
  joinWarnings(warnings: string[]): string {
    const lines = warnings.map((warning) => this.diagnostic(warning).trim()).filter(Boolean);
    if (this.lang === "zh") return lines.join("；");
    if (this.lang === "ja") return lines.map((line) => /[。！？]$/.test(line) ? line : `${line}。`).join("");
    return lines.map((line) => /[.!?]$/.test(line) ? line : `${line}.`).join(" ");
  }

  failuresFoot(n: number): string {
    return this.lang === "zh" ? `${n} 条无法预览的链接会记进导入报告。` : this.lang === "ja" ? `プレビューできなかったリンク ${n} 件は取り込みレポートに記録します。` : `${n} ${n === 1 ? "link" : "links"} that could not be previewed go into the import report.`;
  }

  select(title: string): string {
    return this.lang === "zh" ? `选择：${title}` : this.lang === "ja" ? `選択：${title}` : `Select: ${title}`;
  }

  byline(author: string, pictures: number, kind: string): string {
    if (this.lang === "zh") return `${author} · ${pictures} 张图片${kind}`;
    if (this.lang === "ja") return `${author} · 画像 ${pictures} 枚${kind}`;
    return `${author} · ${pictures} ${pictures === 1 ? "picture" : "pictures"}${kind}`;
  }

  saveTo(folder: string): string {
    return this.lang === "zh" ? `存到 ${folder}` : this.lang === "ja" ? `保存先 ${folder}` : `Saves to ${folder}`;
  }

  /** Why a pasted link is left out, in the window's language; Chinese keeps the parser's own words. */
  slipReason(slip: ShareSlip, maxItems: number): string {
    if (this.lang === "zh") return slip.reason;
    const ja = this.lang === "ja";
    switch (slip.kind) {
      case "duplicate": return ja ? "上と同じリンクなので 1 回だけ読みます" : "Same as above; read once";
      case "over-limit": return ja ? `一度に ${maxItems} 件までです。次の回に取り込んでください` : `Up to ${maxItems} at a time; import this one in the next batch`;
      case "not-a-note": return ja ? "1 件のノートのリンクではありません。ノートを開いて共有リンクをコピーしてください" : "Not a link to one post. Open a post and copy its share link";
      case "other-site": return ja ? "小紅書のリンクではありません" : "Not a Xiaohongshu link";
      case "no-link": return ja ? "リンクがありません。共有テキストか https:// で始まるリンクを貼ってください" : "No link found. Paste the share text or a link starting with https://";
      default: return slip.reason;
    }
  }

  /** The link's short name on its slip: "笔记 67abc1…5678" in Chinese, the same ID with the window's word otherwise. */
  slipLabel(slip: ShareSlip): string {
    if (this.lang === "zh" || !slip.label.startsWith("笔记 ")) return slip.label;
    return `${this.lang === "ja" ? "ノート" : "Post"} ${slip.label.slice(3)}`;
  }

  /**
   * Why a preview failed and what to do, in the window's language. The import service writes these in Chinese (the
   * report stays Chinese); the known ones are translated here, anything else is shown as it came.
   */
  diagnostic(text: string): string {
    if (this.lang === "zh") return text;
    const ja = this.lang === "ja";
    let out = text;
    // Each known sentence is replaced where it stands, so a reason followed by its next step translates as two.
    for (const [pattern, en, jp] of DIAGNOSTICS) {
      const anywhere = new RegExp(pattern.source.replace(/^\^/, "").replace(/\$$/, ""), "g");
      out = out.replace(anywhere, (...match: unknown[]) => {
        const groups = match.slice(1, -2).map((value) => typeof value === "string" ? value : undefined);
        return (ja ? jp : en)(groups);
      });
    }
    return out;
  }

  /** Progress labels come from the import service in Chinese; the two it uses are known. */
  progress(label: string): string {
    if (this.lang === "zh") return label;
    if (label === W.reading.zh) return this.t("reading");
    if (label === W.saving.zh) return this.t("saving");
    return label;
  }
}

/** Preview failure reasons and next steps the import service writes in Chinese, with their English and Japanese. */
type Say = (groups: Array<string | undefined>) => string;

const DIAGNOSTICS: Array<[RegExp, Say, Say]> = [
  [/^无法预览的链接$/, () => "Link that could not be previewed", () => "プレビューできなかったリンク"],
  [/^本批已有相同来源，已跳过重复项。$/, () => "The same post is already in this batch; this repeat was skipped.", () => "同じ投稿がこの回にすでにあるため、重複分をスキップしました。"],
  [/^已有同源笔记，但来源区标记缺失、位置不对，或笔记里另有引用的标记；为保护你的内容已跳过更新。$/, () => "A note from this post exists, but its source markers are missing, moved, or quoted elsewhere in the note; it was skipped to keep your writing safe.", () => "同じ投稿のノートがありますが、出典欄の印がないか、位置が違うか、ノートの別の場所に引用されています。書き込みを守るため更新しませんでした。"],
  [/^已有同源笔记，但来源区标记缺失、位置不对，或笔记里另有引用的标记；未发起图片或 AI 请求，也未修改文件。$/, () => "A note from this post exists, but its source markers are missing, moved, or quoted elsewhere in the note; no picture or AI request was made and no file was changed.", () => "同じ投稿のノートがありますが、出典欄の印がないか、位置が違うか、ノートの別の場所に引用されています。画像や AI の通信もファイルの変更もしていません。"],
  [/^未提取到正文，请打开原链接核对。$/, () => "No post text was found; open the original link to check.", () => "本文が取れませんでした。元のリンクを開いて確認してください。"],
  [/^未提取到公开图片。$/, () => "No public pictures were found.", () => "公開画像が取れませんでした。"],
  [/^图片刷新失败，当前显示的是本地旧图。$/, () => "Image refresh failed. Showing the previous local copy. ", () => "画像を更新できなかったため、保存済みの画像を表示しています。"],
  [/^下载图片与本地图片不同，旧图保留在 (.+)$/, (g) => `The downloaded image differs from the local copy. The previous image is still at ${g[0]}`, (g) => `ダウンロードした画像は保存済みの画像と異なります。以前の画像は ${g[0]} に残っています。`],
  [/^仅提取到公开 Open Graph 元数据，正文可能被截断。$/, () => "Only the page summary (Open Graph) was read; the text may be cut short.", () => "ページの概要（Open Graph）だけを読みました。本文が途中で切れている可能性があります。"],
  [/^AI 尚未完成配置，已保留可手填模板。$/, () => "AI is not set up yet; the card was kept as a template to fill in.", () => "AI の設定がまだです。カードは手で書けるひな形のまま残しました。"],
  [/^AI 地址必须用 HTTPS，只有本机（localhost、127\.0\.0\.1）可以用 HTTP；没有发送任何内容。$/, () => "The AI address must use HTTPS; only this computer (localhost, 127.0.0.1) may use HTTP. Nothing was sent.", () => "AI のアドレスは HTTPS が必要です。HTTP はこの PC（localhost、127.0.0.1）だけで使えます。何も送信していません。"],
  [/^这次没读到可信的完整正文，存下的可能是摘要或提示页文字；请打开原帖核对。$/, () => "The full post text could not be read reliably; what was saved may be a summary or a notice. Open the original post to check.", () => "本文全体を確実には読めませんでした。保存したのは概要か案内文の可能性があります。元の投稿を開いて確認してください。"],
  [/^写入前这篇笔记换成了别的来源（多半是同步）；没有写入，请重新导入。$/, () => "The note at this path became another post's just before saving, most likely through sync; nothing was written. Import again.", () => "保存の直前に、このノートが別の投稿のものに置き換わりました（同期の可能性があります）。書き込んでいません。もう一度取り込んでください。"],
  [/^你标注过的句子在新正文里找不到了；刷新前的原文留在来源区下面的“刷新前的来源区”。$/, () => "Text you had marked is no longer in the post; the earlier text is kept below the source block under “刷新前的来源区”.", () => "印を付けた文が新しい本文にありません。更新前の本文は出典の欄の下の「刷新前的来源区」に残しました。"],
  [/^图片沿用上次存的 (\d+) 张：原帖这次给出 (\d+) 张，没能逐张核对，可能和新正文对不上。$/, (g) => `The ${g[0] ?? ""} pictures saved earlier are kept: the post now has ${g[1] ?? ""}, and they could not be matched one by one, so they may not fit the new text.`, (g) => `以前保存した画像 ${g[0] ?? ""} 枚をそのまま使います。投稿の画像は今回 ${g[1] ?? ""} 枚で、1 枚ずつ照合できなかったため、新しい本文と合わない可能性があります。`],
  [/^示例图片的位置已有别的文件或文件夹，没有覆盖。$/, () => "Another file or folder is already where the sample picture goes; it was not replaced.", () => "サンプル画像の保存先に別のファイルかフォルダーがあるため、置き換えませんでした。"],
  [/^公开页面请求失败（HTTP (\d+)）。$/, (g) => `The page request failed (HTTP ${g[0] ?? ""}).`, (g) => `ページの取得に失敗しました（HTTP ${g[0] ?? ""}）。`],
  [/^原帖已删除、设为私密，或分享链接已过期。$/, () => "The post was deleted or made private, or the share link has expired.", () => "元の投稿は削除されたか非公開になったか、共有リンクの期限が切れています。"],
  [/^小红书返回了空页面。$/, () => "Xiaohongshu returned an empty page.", () => "小紅書から空のページが返されました。"],
  [/^公开页面返回了不一致的笔记标识，已停止导入。$/, () => "The page named a different post than the link; import stopped.", () => "ページの投稿 ID がリンクと一致しないため、取り込みを止めました。"],
  [/^页面没有提供与链接一致的公开笔记证据。$/, () => "The page gave no sign that it is the post in the link.", () => "ページからリンクの投稿だと確認できませんでした。"],
  [/^该链接不是公开笔记，或页面结构暂不受支持。$/, () => "This link is not a public post, or the page layout is not supported yet.", () => "公開ノートのリンクではないか、まだ対応していないページ構成です。"],
  [/^小红书返回了验证、登录或不可用页面。$/, () => "Xiaohongshu returned a verification, sign-in or unavailable page.", () => "小紅書から認証・ログイン・利用不可のページが返されました。"],
  [/^公开元数据不足，无法确认这是一篇可归档笔记。$/, () => "The page says too little to confirm it is a post that can be saved.", () => "公開情報が少なく、保存できる投稿か確認できません。"],
  [/^只支持小红书公开页面或 xhslink 分享链接。$/, () => "Only public Xiaohongshu pages and xhslink share links are supported.", () => "小紅書の公開ページと xhslink の共有リンクだけに対応しています。"],
  [/^公开页面体积异常，已停止解析。$/, () => "The page is unusually large; reading stopped.", () => "ページが異常に大きいため、読み取りを止めました。"],
  [/^网络请求超时，请稍后重试。$/, () => "The request timed out; try again later.", () => "通信がタイムアウトしました。しばらくしてからもう一度お試しください。"],
  [/^操作已取消。$/, () => "Cancelled.", () => "キャンセルしました。"],
  [/^示例模式不联网。$/, () => "The sample never goes online.", () => "サンプルはネットに接続しません。"],
  [/^小红书没有放行这次匿名访问，转到了登录或验证页(?:（代码 (\d+)）)?。插件不登录，也不绕过验证。$/, (g) => `Xiaohongshu did not let the anonymous visit through and sent it to its sign-in or verification page${g[0] ? ` (code ${g[0]})` : ""}. The plugin does not sign in or get around the check.`, (g) => `小紅書が匿名のアクセスを通さず、ログインか認証のページに転送しました${g[0] ? `（コード ${g[0]}）` : ""}。プラグインはログインせず、認証を回避しません。`],
  [/^检测到循环重定向，已停止请求。$/, () => "The page kept redirecting in a loop; the request stopped.", () => "転送がループしたため、リクエストを止めました。"],
  [/^重定向次数过多，已停止请求。$/, () => "Too many redirects; the request stopped.", () => "転送が多すぎるため、リクエストを止めました。"],
  [/^网络目标(?:不是公开地址|解析到非公开地址)，已停止请求。$/, () => "The address is not a public one; the request stopped.", () => "公開アドレスではないため、リクエストを止めました。"],
  [/^服务器返回了不受支持的压缩格式。$/, () => "The server answered in a compression format the plugin cannot read.", () => "サーバーが対応していない圧縮形式で返しました。"],
  [/^响应超过 (\d+) MB 限制。$/, (g) => `The answer is over the ${g[0] ?? ""} MB limit.`, (g) => `応答が ${g[0] ?? ""} MB の上限を超えています。`],
  [/^这次没读到帖子正文（可能是纯图帖、只有摘要，或登录、删除、错误页）；已存的原文和图片没有改动。$/, () => "No post text came back this time (a picture-only post, a summary only, or a sign-in, deleted or error page); the saved text and pictures were not changed.", () => "今回は投稿の本文が取れませんでした（画像だけの投稿、概要だけ、ログイン・削除・エラーのページなど）。保存済みの本文と画像は変えていません。"],
  [/^重定向目标不在允许的小红书域名或路径中。$/, () => "The redirect led outside the allowed Xiaohongshu addresses.", () => "転送先が許可された小紅書のアドレスではありません。"],
  [/^收藏里失效的帖子无法再取回；如果你之前存过，库里的那篇不会被改动。$/, () => "A post that is gone cannot be fetched again; a copy you saved earlier stays as it is.", () => "消えた投稿はもう取得できません。以前保存したノートはそのまま残ります。"],
  [/^确认它是公开笔记而不是主页\/专辑，并在浏览器中检查链接仍可打开。$/, () => "Check that it is a public post, not a profile or board, and that the link still opens in a browser.", () => "プロフィールやボードではなく公開ノートであること、ブラウザでリンクが開けることを確認してください。"],
  [/^隔一段时间再试，或先在浏览器里打开原链接确认公开可见；插件不会尝试绕过平台限制。$/, () => "Try again later, or open the link in a browser to check it is public; the plugin does not get around platform limits.", () => "時間をおいて試すか、ブラウザでリンクを開いて公開か確認してください。プラグインはプラットフォームの制限を回避しません。"],
  [/^稍后重试；插件不会尝试绕过平台限制。$/, () => "Try again later; the plugin does not get around platform limits.", () => "時間をおいてもう一度お試しください。プラグインはプラットフォームの制限を回避しません。"],
  [/^检查网络后重试该条链接。$/, () => "Check your connection and try this link again.", () => "接続を確認して、このリンクをもう一度お試しください。"],
  [/^打开原链接确认公开可见；若仍失败，请保留错误说明用于兼容性修复。$/, () => "Open the link to check it is public; if it still fails, keep this message for a compatibility fix.", () => "リンクを開いて公開か確認してください。それでも失敗する場合は、修正のためにこのメッセージを控えてください。"],
];
