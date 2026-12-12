import { App, Modal, Setting } from "obsidian";
import type EvidenceInboxPlugin from "../main";
import { Strings } from "./i18n";

export class EvidenceInboxOnboardingModal extends Modal {
  private startingImport = false;

  /** `draft` is what the import window held when the quick start was opened from it; it goes back there. */
  constructor(app: App, private readonly owner: EvidenceInboxPlugin, private readonly draft = "") {
    super(app);
  }

  startImport(sample = false): void {
    this.startingImport = true;
    this.close();
    this.owner.openImportModal(this.draft, sample);
  }

  onOpen(): void {
    const s = new Strings();
    this.titleEl.setText(s.t("guideTitle"));
    this.modalEl.addClass("evidence-inbox-modal", "ei-quick-start", "ap", "ap-modal");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", {
      text: s.t("guideLead")
    });
    const list = contentEl.createEl("ol");
    list.createEl("li", { text: s.t("guide1") });
    list.createEl("li", { text: s.t("guide2") });
    list.createEl("li", { text: s.t("guide3") });
    list.createEl("li", { text: s.t("guide4") });
    list.createEl("li", { text: s.t("guide5") });
    contentEl.createEl("p", {
      cls: "ap-notice",
      text: s.t("guideBounds")
    });
    if (s.t("uiNote")) contentEl.createEl("p", { cls: "ei-muted", text: s.t("uiNote") });
    const dismiss = this.draft ? { zh: "返回", en: s.t("back"), ja: s.t("later") }[s.lang] : s.t("later");
    new Setting(contentEl)
      .addButton((button) => button.setButtonText(dismiss).onClick(() => this.close()))
      .addButton((button) => button.setButtonText(s.t("sample")).onClick(() => this.startImport(true)))
      .addButton((button) => button.setButtonText(s.t("start")).setCta().onClick(() => this.startImport()));
  }

  onClose(): void {
    this.contentEl.empty();
    if (this.draft && !this.startingImport) this.owner.openImportModal(this.draft);
  }
}
