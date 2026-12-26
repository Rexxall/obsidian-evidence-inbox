import { Notice, Plugin } from "obsidian";
import { normalizeSettings, type EvidenceInboxSettings } from "./settings";
import { readDataFile, setAside } from "./core/data-file";
import { ObsidianHttpGateway } from "./network/http";
import { localDate } from "./core/markdown";
import { EvidenceImportModal } from "./ui/import-modal";
import { Strings } from "./ui/i18n";
import { EvidenceInboxOnboardingModal } from "./ui/onboarding-modal";
import { EvidenceInboxSettingTab } from "./ui/settings-tab";
import { decorateNoteZones } from "./ui/note-zones";
import { createAiClient } from "./ai/kit";
import { cacheForAddress, cacheWithoutCredentials, migrateAiSettings } from "./ai/migrate";
import { aiAddressHasCredentials, aiIsConfigured } from "./settings";
import { resolveProvider, type AiClient } from "./vendor/rex-ai-kit/index";

export default class EvidenceInboxPlugin extends Plugin {
  declare settings: EvidenceInboxSettings;
  ai!: AiClient;
  readonly http = new ObsidianHttpGateway();
  private importModal: EvidenceImportModal | null = null;
  readonly strings = new Strings();
  /** data.json is there but could not be read: the defaults in memory must not replace it unseen. */
  private dataUnreadable = false;
  private settingTab: EvidenceInboxSettingTab | null = null;

  async onload(): Promise<void> {
    const read = await readDataFile(() => this.loadData(), false);
    this.dataUnreadable = read.state === "unreadable";
    if (this.dataUnreadable) new Notice(this.strings.t("dataUnreadable"), 10_000);
    await this.useData(read.state === "ok" ? read.data : null);
    this.applyTidyProperties();
    this.settingTab = new EvidenceInboxSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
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

  private async useData(loaded: object | null): Promise<void> {
    this.settings = normalizeSettings(loaded, this.app.vault.configDir);
    // Address, model and key name from 0.3.x and earlier become one AI slot; the old key keeps being read.
    const { ai, changed } = migrateAiSettings(loaded, this.app.secretStorage);
    this.settings.ai = ai;
    // No network here: the client only sends requests from Check, Refresh or an import.
    this.ai = createAiClient(this.app.secretStorage, cacheForAddress(this.settings.modelCache, resolveProvider(ai)));
    const cached = (loaded as { modelCache?: unknown } | null | undefined)?.modelCache;
    const cacheChanged = JSON.stringify(cached) !== JSON.stringify(this.settings.modelCache);
    const tell = !this.settings.aiAddressNoticed && aiAddressHasCredentials(this.settings, this.ai);
    if (tell) {
      this.settings.aiAddressNoticed = true;
      new Notice(this.strings.t("addressCredentials"), 15_000);
    }
    if (loaded && (changed || cacheChanged || tell)) await this.saveSettings();
  }

  /** Copies an unreadable data.json aside before the first save over it. Returns false when nothing may be saved. */
  private async mayOverwrite(): Promise<boolean> {
    const { vault } = this.app;
    const found = await setAside(vault.adapter, this.manifest.dir ?? `${vault.configDir}/plugins/${this.manifest.id}`, localDate(new Date().toISOString()));
    if (found.state === "unreadable") {
      new Notice(this.strings.t("dataNotSaved"), 10_000);
      return false;
    }
    this.dataUnreadable = false;
    if (found.state === "ok") {
      // Whole again, for example once a sync has finished: what was saved comes back instead of being written over.
      await this.useData(found.data);
      this.applyTidyProperties();
      this.settingTab?.update();
      new Notice(this.strings.t("dataBack"), 10_000);
      return false;
    }
    if (found.state === "aside" && found.backup) new Notice(`${this.strings.t("dataCopied")} ${found.backup}`, 10_000);
    return true;
  }

  async saveSettings(): Promise<void> {
    if (this.dataUnreadable && !await this.mayOverwrite()) return;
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
