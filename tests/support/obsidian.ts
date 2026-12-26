// The runtime pieces of the obsidian package that the code under test touches; the real package ships types only.
export class TFile {
  path = "";
  extension = "";
}

/** Tests set `globalThis.__obsidianLanguage` to try another app language; English otherwise. */
export function getLanguage(): string {
  return (globalThis as { __obsidianLanguage?: string }).__obsidianLanguage ?? "en";
}

/** Enough of Modal for the window hand-offs under test; nothing is drawn. */
export class Modal {
  constructor(readonly app: unknown) {}
  open(): void {}
  close(): void {}
}

export class Notice {
  /** What was said, for tests that count it. */
  static shown: string[] = [];
  constructor(readonly message: string) { Notice.shown.push(message); }
}

export class Setting {}

export class Scope {}

export const Platform = { isDesktopApp: true };

/** Tests set `globalThis.__obsidianRequestUrl` to see what would be sent; nothing goes online. */
export function requestUrl(request: unknown): Promise<unknown> {
  const send = (globalThis as { __obsidianRequestUrl?: (request: unknown) => Promise<unknown> }).__obsidianRequestUrl;
  return send ? send(request) : Promise.reject(new Error("requestUrl is not available in tests"));
}

export const apiVersion = "1.13.0";

/** Enough of Plugin to load the real plugin class: nothing is registered or drawn. */
export class Plugin {
  constructor(readonly app: unknown, readonly manifest: unknown) {}
  register(): void {}
  addSettingTab(): void {}
  addRibbonIcon(): void {}
  addCommand(): void {}
  registerMarkdownPostProcessor(): void {}
  registerObsidianProtocolHandler(): void {}
}

export class PluginSettingTab {
  containerEl = { addClass: () => undefined };
  constructor(readonly app: unknown) {}
  update(): void {}
  hide(): void {}
}

export class SettingPage {}
