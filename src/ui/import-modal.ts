import { App, Modal, Notice, Setting, TFile } from "obsidian";
import type EvidenceInboxPlugin from "../main";
import type { ImportOptions, ImportResult, KnowledgeTemplateId, PreviewItem } from "../types";
import { KNOWLEDGE_TEMPLATES } from "../core/knowledge-templates";
import { classifyShareInput, extractShareUrls, type ShareSlip } from "../core/urls";
import { sanitizeDiagnostic } from "../core/security";
import { EvidenceImportService, UNREADABLE_TITLE, aiTargets, type BatchImportResult } from "../import/import-service";
import { createObsidianPicker } from "./obsidian-picker";
import { folderOf } from "../core/paths";
import { SAMPLE_URL } from "../core/sample";
import { Strings } from "./i18n";

const OUTCOME_TONES: Record<ImportResult["outcome"], string> = {
  created: "is-good",
  updated: "is-accent",
  partial: "is-warn",
  skipped: "",
  failed: "is-bad"
};

export class EvidenceImportModal extends Modal {
  private inputText = "";
  private previews: PreviewItem[] = [];
  private selected = new Set<number>();
  private template: KnowledgeTemplateId;
  private localizeImages: boolean;
  private generateWithAi = false;
  private busy = false;
  private disposed = false;
  private controller: AbortController | null = null;
  private progressStep: 2 | 3 = 2;
  /** The previews come from the bundled sample: no network, no AI. */
  private sampleMode = false;

  private stage: "input" | "other" = "input";
  private readonly s = new Strings();

  constructor(
    app: App,
    private readonly owner: EvidenceInboxPlugin,
    initialText = "",
    private readonly startWithSample = false
  ) {
    super(app);
    this.inputText = initialText.trim();
    this.template = owner.settings.defaultTemplate;
    this.localizeImages = owner.settings.localizeImagesByDefault;
  }

  onOpen(): void {
    this.disposed = false;
    this.modalEl.addClass("evidence-inbox-modal", "ap", "ap-modal");
    this.modalEl.toggleClass("ap-signed", this.owner.settings.serifNumbers);
    if (this.startWithSample) void this.loadPreview(true);
    else this.renderInput();
  }

  onClose(): void {
    this.disposed = true;
    this.controller?.abort();
    this.controller = null;
    this.contentEl.empty();
    this.owner.releaseImportModal(this);
  }

  close(): void {
    if (this.busy) {
      new Notice(this.s.t("busyClose"));
      return;
    }
    super.close();
  }

  cancelAndClose(): void {
    this.controller?.abort();
    this.busy = false;
    super.close();
  }

  /** Adds links handed over while the window is still on its first step. Returns false once it has moved on. */
  appendInput(text: string): boolean {
    if (this.busy || this.stage !== "input") return false;
    this.inputText = [this.inputText, text.trim()].filter(Boolean).join("\n");
    this.renderInput();
    return true;
  }

  private renderInput(): void {
    this.stage = "input";
    this.titleEl.setText(this.s.t("title"));
    const { contentEl } = this;
    contentEl.empty();
    this.renderSteps(1);
    contentEl.createEl("p", { cls: "ei-lead", text: this.s.t("lead") });
    const textarea = contentEl.createEl("textarea", {
      cls: "evidence-inbox-input",
      attr: { rows: "6", placeholder: this.s.t("placeholder") }
    });
    textarea.value = this.inputText;
    const slipsEl = contentEl.createDiv({ cls: "ei-slips", attr: { "aria-live": "polite" } });
    let frame = 0;
    textarea.addEventListener("input", () => {
      this.inputText = textarea.value;
      // One update per frame however fast the paste or typing comes in.
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        this.renderSlips(slipsEl);
      });
    });
    const detected = contentEl.createDiv({ cls: "ei-clip" });
    void this.offerClipboard(detected, textarea);
    const foot = this.renderFoot(this.s.t("inputFoot"));
    const quickStart = foot.createEl("button", { text: this.s.t("guide") });
    quickStart.addEventListener("click", () => this.openGuide());
    const sample = foot.createEl("button", { text: this.s.t("sample") });
    sample.addEventListener("click", () => void this.loadPreview(true));
    const preview = foot.createEl("button", { text: this.s.t("preview"), cls: "mod-cta" });
    preview.addEventListener("click", () => void this.loadPreview());
    this.previewButton = preview;
    this.renderSlips(slipsEl);
  }

  private previewButton: HTMLButtonElement | null = null;

  /** Opens the quick start in place of this window; what was pasted comes back when the import window reopens. */
  openGuide(): void {
    this.close();
    this.owner.openOnboarding(this.inputText);
  }

  /** One numbered slip per link: the ones Preview will read, and for the rest the reason, before anything is fetched. */
  private renderSlips(holder: HTMLElement): void {
    const { slips, ready } = classifyShareInput(this.inputText, this.owner.settings.maxBatchSize);
    holder.empty();
    holder.toggleClass("is-empty", slips.length === 0);
    if (this.previewButton) {
      this.previewButton.setText(ready ? this.s.previewCount(ready) : this.s.t("preview"));
      this.previewButton.disabled = ready === 0;
    }
    let number = 0;
    for (const slip of slips) {
      const usable = slip.kind === "note" || slip.kind === "short";
      if (usable) number += 1;
      this.renderSlip(holder, slip, usable ? number : 0);
    }
  }

  private renderSlip(holder: HTMLElement, slip: ShareSlip, number: number): void {
    const usable = number > 0;
    const row = holder.createDiv({ cls: `ei-slip ${usable ? "is-ready" : slip.kind === "duplicate" ? "is-muted" : "is-out"}` });
    const tag = row.createSpan({ cls: "ei-slip-no", text: usable ? String(number).padStart(2, "0") : "—" });
    tag.toggleClass("ap-sig-num", usable && this.owner.settings.serifNumbers);
    const label = this.s.slipLabel(slip);
    if (label) row.createSpan({ cls: "ei-slip-label", text: label, attr: { title: label } });
    row.createSpan({
      cls: "ei-slip-note",
      text: usable ? this.s.t(slip.kind === "short" ? "shortLink" : "readable") : this.s.slipReason(slip, this.owner.settings.maxBatchSize)
    });
  }

  /** Offers, never fills on its own: links found on the clipboard are added only when the chip is clicked. */
  private async offerClipboard(holder: HTMLElement, textarea: HTMLTextAreaElement): Promise<void> {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return;
    }
    if (this.disposed || !holder.isConnected) return;
    const found = extractShareUrls(text, this.owner.settings.maxBatchSize).urls;
    const known = new Set(extractShareUrls(this.inputText, 10).urls);
    const fresh = found.filter((url) => !known.has(url));
    if (!fresh.length) return;
    const chip = holder.createEl("button", { cls: "ei-clip-chip", text: this.s.clipboard(fresh.length) });
    chip.addEventListener("click", () => {
      this.inputText = [this.inputText.trim(), text.trim()].filter(Boolean).join("\n");
      textarea.value = this.inputText;
      textarea.dispatchEvent(new Event("input"));
      holder.empty();
      textarea.focus();
    });
  }

  /** Paste → Preview → Import, so it is always clear which step writes to the vault. */
  private renderSteps(current: 1 | 2 | 3, allDone = false): void {
    const steps = this.contentEl.createDiv({ cls: "ei-steps" });
    [this.s.t("stepPaste"), this.s.t("stepPreview"), this.s.t("stepImport")].forEach((label, index) => {
      const step = index + 1;
      if (index > 0) steps.createSpan({ cls: "ei-step-sep", text: "—" });
      const state = allDone || step < current ? "is-done" : step === current ? "is-current" : "";
      const item = steps.createSpan({ cls: `ei-step ${state}`.trim() });
      item.createSpan({ cls: "ei-step-n", text: state === "is-done" ? "✓" : String(step) });
      item.createSpan({ text: label });
    });
  }

  private renderFoot(note: string): HTMLElement {
    const foot = this.contentEl.createDiv({ cls: "ei-foot" });
    foot.createDiv({ cls: "ei-foot-note", text: note });
    return foot;
  }

  private async loadPreview(sample = false): Promise<void> {
    if (this.busy) return;
    const parsed = sample
      ? { urls: [SAMPLE_URL], rejected: [], truncated: false }
      : extractShareUrls(this.inputText, this.owner.settings.maxBatchSize);
    if (parsed.urls.length === 0) {
      new Notice(this.s.t("noLinks"));
      return;
    }
    if (parsed.rejected.length) new Notice(this.s.ignored(parsed.rejected.length));
    if (parsed.truncated) new Notice(this.s.truncated(this.owner.settings.maxBatchSize));
    this.busy = true;
    this.sampleMode = sample;
    if (sample) this.generateWithAi = false;
    const controller = new AbortController();
    this.controller = controller;
    this.progressStep = 2;
    this.renderProgress(this.s.t("reading"), 0, parsed.urls.length);
    const service = this.createService(controller.signal);
    try {
      this.previews = await service.preview(parsed.urls, (progress) => {
        this.renderProgress(progress.label, progress.completed, progress.total);
      });
      this.selected.clear();
      this.previews.forEach((item, index) => {
        if (item.kind === "success" && !item.batchDuplicate && !item.summaryOnly && !(item.duplicatePath && item.duplicateManaged === false)) {
          this.selected.add(index);
        }
      });
      this.renderPreview();
    } catch (error) {
      if (!this.disposed) {
        new Notice(controller.signal.aborted ? this.s.t("previewCancelled") : this.s.previewFailed(this.s.diagnostic(sanitizeDiagnostic(error))));
        this.renderInput();
      }
    } finally {
      if (this.controller === controller) this.controller = null;
      this.busy = false;
    }
  }

  private createService(signal: AbortSignal): EvidenceImportService {
    return this.sampleMode
      ? EvidenceImportService.forSample(this.app, this.owner.settings, signal)
      : new EvidenceImportService(this.app, this.owner.settings, this.owner.http, this.owner.ai, signal);
  }

  private renderProgress(label: string, completed: number, total: number): void {
    this.stage = "other";
    this.titleEl.setText(this.s.t("working"));
    this.contentEl.empty();
    this.renderSteps(this.progressStep);
    const card = this.contentEl.createDiv({ cls: "ap-card is-inset ei-progress" });
    card.createDiv({ cls: "ei-progress-label", text: this.s.progress(label) });
    const meter = card.createDiv({ cls: "ap-meter" });
    meter.createEl("i").style.setProperty("--ap-value", `${total ? Math.min(completed / total, 1) * 100 : 0}%`);
    card.createDiv({ cls: "ei-count", text: `${completed} / ${total}` }).toggleClass("ap-sig-num", this.owner.settings.serifNumbers);
    if (this.controller && !this.controller.signal.aborted) {
      const foot = this.renderFoot(this.s.t("cancelFoot"));
      const cancel = foot.createEl("button", { text: this.s.t("cancel") });
      cancel.addEventListener("click", () => this.controller?.abort());
    }
  }

  private renderPreview(): void {
    this.stage = "other";
    this.titleEl.setText(this.s.t("checkTitle"));
    const { contentEl } = this;
    contentEl.empty();
    this.renderSteps(2);
    const successes = this.previews.filter((item) => item.kind === "success").length;
    const selectable = this.previews.filter((item) =>
      item.kind === "success" && !item.batchDuplicate && !item.summaryOnly && !(item.duplicatePath && item.duplicateManaged === false)
    ).length;
    const failures = this.previews.length - successes;
    const summaryOnly = this.previews.filter((item) => item.kind === "success" && item.summaryOnly && !item.batchDuplicate).length;
    const summary = contentEl.createDiv({ cls: "ei-summary" });
    for (const part of this.s.summary(selectable, successes - selectable - summaryOnly, failures, summaryOnly)) {
      if (typeof part === "number") summary.createEl("strong", { text: String(part) });
      else if (part) summary.appendText(part);
    }
    summary.createSpan({ cls: "ei-muted", text: `\u3000${this.s.t("previewNoWrite")}` });

    const list = contentEl.createDiv({ cls: "evidence-inbox-preview-list" });
    this.previews.forEach((item, index) => this.renderPreviewItem(list, item, index));

    const options = contentEl.createDiv({ cls: "ei-options" });
    const chosen = KNOWLEDGE_TEMPLATES.find((template) => template.id === this.template);
    const templateSetting = new Setting(options)
      .setName(this.s.t("card"))
      .setDesc(chosen ? this.s.templateDescription(chosen.id, chosen.description) : "");
    createObsidianPicker(
      this.app,
      templateSetting.controlEl,
      KNOWLEDGE_TEMPLATES.map((template) => ({ value: template.id, label: this.s.templateLabel(template.id, template.label), desc: this.s.templateDescription(template.id, template.description) })),
      this.template,
      (value: KnowledgeTemplateId) => {
        this.template = value;
        if (this.template === "raw") this.generateWithAi = false;
        this.renderPreview();
      },
      this.s.t("card")
    );

    new Setting(options)
      .setName(this.s.t("localize"))
      .setDesc(this.s.t("localizeDesc"))
      .addToggle((toggle) => toggle.setValue(this.localizeImages).onChange((value) => {
        this.localizeImages = value;
      }));

    // Decided by the posts about to be imported: real posts go to AI when it is on, the sample never does. A mixed
    // batch shows what is sent, plus that the sample is left out.
    const targets = aiTargets(this.previews, this.selected);
    const aiReady = this.owner.aiReady() && targets.real > 0;
    const aiDesc = targets.real === 0 && targets.sample > 0
      ? this.s.t("aiSample")
      : this.owner.aiReady()
      ? [this.s.t("aiReady"), targets.sample ? this.s.t("aiSample") : ""].filter(Boolean).join(" ")
      : this.s.t("aiOff");
    const aiLocked = this.template === "raw" || !aiReady;
    if (aiLocked) this.generateWithAi = false;
    const aiSetting = new Setting(options)
      .setName(this.s.t("ai"))
      .setDesc(aiDesc)
      .addToggle((toggle) => toggle
        .setValue(this.generateWithAi)
        .onChange((value) => { this.generateWithAi = value; }));
    // One switch for the row and its toggle, so neither re-enables the other.
    aiSetting.setDisabled(aiLocked);

    const foot = this.renderFoot(failures ? this.s.failuresFoot(failures) : this.s.t("noBreak"));
    const back = foot.createEl("button", { text: this.s.t("back") });
    back.addEventListener("click", () => this.renderInput());
    const importButton = foot.createEl("button", { text: this.s.importCount(this.selected.size), cls: "mod-cta" });
    importButton.disabled = this.selected.size === 0;
    importButton.addEventListener("click", () => void this.runImport());
  }

  private renderPreviewItem(container: HTMLElement, item: PreviewItem, index: number): void {
    const row = container.createDiv({ cls: "ei-item" });
    if (item.kind === "failure") {
      row.addClass("is-off", "is-failure");
      row.createSpan({ cls: "ei-check-spacer" });
      row.createDiv({ cls: "ei-thumb is-empty" });
      const meta = row.createDiv({ cls: "ei-meta" });
      meta.createDiv({ cls: "ei-title", text: this.s.t("cannotPreview") });
      meta.createDiv({ cls: "ei-sub", text: this.s.diagnostic(item.reason) });
      meta.createDiv({ cls: "ei-sub", text: this.s.diagnostic(item.recovery) });
      meta.createDiv({ cls: "ei-path", text: item.displayUrl, attr: { title: item.displayUrl } });
      row.createSpan({ cls: "ap-pill is-bad", text: this.s.t("cannotPreview") });
      return;
    }
    const blocked = Boolean(item.batchDuplicate || item.summaryOnly || item.duplicatePath && item.duplicateManaged === false);
    const checkbox = row.createEl("input", { cls: "ei-check", attr: { type: "checkbox", "aria-label": this.s.select(item.source.title) } });
    checkbox.checked = this.selected.has(index);
    checkbox.disabled = blocked;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) this.selected.add(index); else this.selected.delete(index);
      this.renderPreview();
    });
    if (blocked || !checkbox.checked) row.addClass("is-off");
    // Remote images are not loaded here; the tile only shows how many will be saved.
    const thumb = row.createDiv({ cls: "ei-thumb" });
    thumb.createSpan({ cls: "ei-thumb-count", text: String(item.source.images.length) });
    thumb.createSpan({ cls: "ei-thumb-unit", text: this.s.t("pictures") });
    const meta = row.createDiv({ cls: "ei-meta" });
    meta.createDiv({ cls: "ei-title", text: item.source.title });
    const kind = item.source.sourceKind === "video" ? this.s.t("video") : item.source.sourceKind === "image" ? this.s.t("imagePost") : "";
    meta.createDiv({ cls: "ei-sub", text: this.s.byline(item.source.author, item.source.images.length, kind) });
    const excerpt = item.source.body.slice(0, 180);
    meta.createDiv({ cls: "ei-excerpt", text: excerpt || this.s.t("noBody") });
    // Where it goes, in a few words; the full path is in the tooltip.
    meta.createDiv({ cls: "ei-path", text: this.s.saveTo(folderOf(item.plannedPath, this.s.t("root"))), attr: { title: item.plannedPath } });
    if (item.summaryOnly) {
      meta.createDiv({ cls: "ei-sub", text: this.s.t("summaryOnlyNote") });
    } else if (item.duplicatePath && item.duplicateManaged) {
      meta.createDiv({ cls: "ei-sub", text: this.s.t("updateNote") });
    } else if (item.duplicatePath && !item.batchDuplicate) {
      meta.createDiv({ cls: "ei-sub", text: this.s.t("conflictNote") });
    }
    if (item.batchDuplicate) row.createSpan({ cls: "ap-pill", text: this.s.t("pillBatchDup") });
    else if (item.summaryOnly) row.createSpan({ cls: "ap-pill is-warn", text: this.s.t("pillSkip") });
    else if (item.duplicatePath && item.duplicateManaged) row.createSpan({ cls: "ap-pill is-accent", text: this.s.t("pillUpdate") });
    else if (item.duplicatePath) row.createSpan({ cls: "ap-pill is-warn", text: this.s.t("pillConflict") });
    else row.createSpan({ cls: "ap-pill is-good", text: this.s.t("pillNew") });
  }

  private async runImport(): Promise<void> {
    if (this.busy || this.selected.size === 0) return;
    this.busy = true;
    const controller = new AbortController();
    this.controller = controller;
    const selectedPreviews = this.previews.filter((item, index) => item.kind === "failure" || this.selected.has(index));
    const options: ImportOptions = {
      template: this.template,
      localizeImages: this.localizeImages,
      generateWithAi: this.generateWithAi
    };
    this.progressStep = 3;
    this.renderProgress(this.s.t("saving"), 0, selectedPreviews.length);
    const service = this.createService(controller.signal);
    try {
      const batch = await service.importPreviews(selectedPreviews, options, (progress) => {
        this.renderProgress(progress.label, progress.completed, progress.total);
      });
      this.renderResults(batch);
    } catch (error) {
      if (!this.disposed) {
        new Notice(controller.signal.aborted ? this.s.t("importCancelled") : this.s.importFailed(this.s.diagnostic(sanitizeDiagnostic(error))));
        this.renderPreview();
      }
    } finally {
      if (this.controller === controller) this.controller = null;
      this.busy = false;
    }
  }

  private renderResults(batch: BatchImportResult): void {
    this.stage = "other";
    this.titleEl.setText(this.s.t("results"));
    const { contentEl } = this;
    contentEl.empty();
    this.renderSteps(3, true);
    const summary = new Map<ImportResult["outcome"], number>();
    batch.results.forEach((result) => summary.set(result.outcome, (summary.get(result.outcome) ?? 0) + 1));
    const chips = contentEl.createDiv({ cls: "ei-summary" });
    for (const [outcome, count] of summary) {
      chips.createSpan({ cls: `ap-pill ${OUTCOME_TONES[outcome]}`.trim(), text: `${this.s.outcome(outcome)} ${count}` });
    }
    const list = contentEl.createDiv({ cls: "evidence-inbox-results" });
    for (const result of batch.results) {
      const row = list.createDiv({ cls: `ei-item is-${result.outcome}` });
      const meta = row.createDiv({ cls: "ei-meta" });
      // A post's own title is never translated; only the placeholder for a link that could not be read is the plugin's.
      meta.createDiv({ cls: "ei-title", text: result.title === UNREADABLE_TITLE ? this.s.diagnostic(result.title) : result.title });
      if (result.path) meta.createDiv({ cls: "ei-path", text: this.s.saveTo(folderOf(result.path, this.s.t("root"))), attr: { title: result.path } });
      else if (result.displayUrl.startsWith("http")) meta.createDiv({ cls: "ei-path", text: result.displayUrl, attr: { title: result.displayUrl } });
      if (result.reason) meta.createDiv({ cls: "ei-sub", text: this.s.diagnostic(result.reason) });
      if (result.warnings.length) meta.createDiv({ cls: "ei-sub", text: this.s.joinWarnings(result.warnings) });
      row.createSpan({ cls: `ap-pill ${OUTCOME_TONES[result.outcome]}`.trim(), text: this.s.outcome(result.outcome) });
      if (result.path) {
        const open = row.createEl("button", { text: this.s.t("openNote") });
        open.addEventListener("click", () => void this.openPath(result.path!));
      }
    }
    const foot = this.renderFoot(batch.reportPath ? this.s.t("reportFoot") : "");
    if (batch.reportPath) {
      const report = foot.createEl("button", { text: this.s.t("openReport") });
      report.addEventListener("click", () => void this.openPath(batch.reportPath!));
    }
    const failedPreviewUrls = this.previews
      .filter((item): item is Extract<PreviewItem, { kind: "failure" }> => item.kind === "failure")
      .map((item) => item.inputUrl);
    const partialOrFailedSourceUrls = batch.results
      .filter((result) => ["failed", "partial"].includes(result.outcome) && result.sourceId)
      .map((result) => {
        const original = this.previews.find((item) =>
          item.kind === "success" && item.source.sourceId === result.sourceId
        );
        return original?.inputUrl ?? result.displayUrl;
      });
    const failedUrls = [...new Set([...failedPreviewUrls, ...partialOrFailedSourceUrls])];
    if (failedUrls.length) {
      const retry = foot.createEl("button", { text: this.s.t("retry") });
      retry.addEventListener("click", () => {
        this.inputText = failedUrls.join("\n");
        this.renderInput();
      });
    }
    const done = foot.createEl("button", { text: this.s.t("done"), cls: "mod-cta" });
    done.addEventListener("click", () => this.close());
  }

  private async openPath(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) await this.app.workspace.getLeaf(true).openFile(file);
  }
}

