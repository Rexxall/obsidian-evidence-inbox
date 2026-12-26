import { Notice, Plugin } from "obsidian";
import { normalizeSettings, type EvidenceInboxSettings } from "./settings";
import { ObsidianHttpGateway } from "./network/http";
import { EvidenceImportModal } from "./ui/import-modal";
import { Strings } from "./ui/i18n";
import { EvidenceInboxOnboardingModal } from "./ui/onboarding-modal";
import { EvidenceInboxSettingTab } from "./ui/settings-tab";
import { decorateNoteZones } from "./ui/note-zones";
import { createAiClient } from "./ai/kit";
import { cacheWithoutCredentials, migrateAiSettings } from "./ai/migrate";
import { aiIsConfigured } from "./settings";
import type { AiClient } from "./vendor/rex-ai-kit/index";

export default class EvidenceInboxPlugin extends Plugin {
  declare settings: EvidenceInboxSettings;
  ai!: AiClient;
  readonly http = new ObsidianHttpGateway();
  private importModal: EvidenceImportModal | null = null;
  readonly strings = new Strings();

  async onload(): Promise<void> {
    const loaded: unknown = await this.loadData();
    this.settings = normalizeSettings(loaded, this.app.vault.configDir);
    // Address, model and key name from 0.3.x and earlier become one AI slot; the old key keeps being read.
    const { ai, changed } = migrateAiSettings(loaded, this.app.secretStorage);
    this.settings.ai = ai;
    // No network here: the client only sends requests from Check, Refresh or an import.
    this.ai = createAiClient(this.app.secretStorage, this.settings.modelCache);
    const cached = (loaded as { modelCache?: unknown } | null | undefined)?.modelCache;
    const cacheChanged = JSON.stringify(cached) !== JSON.stringify(this.settings.modelCache);
    if (loaded && (changed || cacheChanged)) await this.saveSettings();
    this.applyTidyProperties();
    this.addSettingTab(new EvidenceInboxSettingTab(this.app, this));
    this.registerMarkdownPostProcessor((element, context) => decorateNoteZones(element, context));
    this.addRibbonIcon("inbox", this.strings.t("ribbon"), () => this.openImportModal());
    this.addCommand({
      id: "import-xhs-links",
      name: this.strings.t("cmdImport"),
      callback: () => this.openImportModal()
    });
    this.addCommand({
      id: "quick-start",
      name: this.strings.t("cmdGuide"),
      callback: () => this.openOnboarding()
    });
    // obsidian://evidence-inbox?url=… opens the import window with the link filled in; nothing is fetched until Preview.
    this.registerObsidianProtocolHandler("evidence-inbox", (params) => {
      const text = [params.url, params.text].filter((value): value is string => typeof value === "string" && value.length > 0).join("\n");
      this.openImportModal(text);
    });
    // Nothing opens by itself on startup. The quick start stays one click away: the command, settings, and the import window.
  }

  async saveSettings(): Promise<void> {
    if (this.ai) this.settings.modelCache = cacheWithoutCredentials(this.ai.cache.toJSON());
    await this.saveData(this.settings);
  }

  /** One class on body; the stylesheet hides the plugin's own properties only inside its notes' property panels. */
  applyTidyProperties(): void {
    document.body.toggleClass("ei-tidy-properties", this.settings.tidyProperties);
  }

  onunload(): void {
    document.body.removeClass("ei-tidy-properties");
    this.importModal?.cancelAndClose();
    this.importModal = null;
  }

  /** `sample` opens straight on the preview of the bundled made-up post. */
  openImportModal(initialText = "", sample = false): void {
    if (this.importModal) {
      if (initialText && this.importModal.appendInput(initialText)) return;
      new Notice(this.strings.t("alreadyOpen"));
      return;
    }
    this.importModal = new EvidenceImportModal(this.app, this, initialText, sample);
    this.importModal.open();
  }

  releaseImportModal(modal: EvidenceImportModal): void {
    if (this.importModal === modal) this.importModal = null;
  }

  openOnboarding(draft = ""): void {
    new EvidenceInboxOnboardingModal(this.app, this, draft).open();
  }

  /** AI is on and the chosen service has what it needs to be called. */
  aiReady(): boolean {
    return aiIsConfigured(this.settings, this.ai);
  }
}
