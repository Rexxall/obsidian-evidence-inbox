import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EvidenceInboxPlugin from "../src/main";
import { aiAddressHasCredentials } from "../src/settings";
import { EvidenceInboxSettingTab } from "../src/ui/settings-tab";
import { Notice } from "./support/obsidian";

const SAVED = JSON.stringify({ captureFolder: "我的收藏", aiEnabled: true, ai: { provider: "openai", model: "m", secretName: "my-key" } });

/** data.json as Obsidian hands it over: null without a file, undefined when it cannot be parsed. No network, no vault. */
async function load(text: string | null, locked = false) {
  const files = new Map<string, string>(text === null ? [] : [["plug/data.json", text]]);
  const app = {
    secretStorage: { getSecret: () => null, setSecret: () => undefined },
    vault: { configDir: "cfg", adapter: {
      exists: async (path: string) => files.has(path),
      readBinary: async (path: string) => {
        if (locked) throw new Error("EACCES");
        return new TextEncoder().encode(files.get(path)).buffer;
      },
      writeBinary: async (path: string, bytes: ArrayBuffer) => { files.set(path, new TextDecoder().decode(bytes)); }
    } }
  };
  const Plugin = EvidenceInboxPlugin as unknown as new (app: unknown, manifest: unknown) => EvidenceInboxPlugin;
  const plugin = new Plugin(app, { id: "evidence-inbox", dir: "plug" });
  plugin.loadData = async () => {
    const now = files.get("plug/data.json");
    if (now === undefined) return null;
    try { return locked ? undefined : JSON.parse(now) as unknown; } catch { return undefined; }
  };
  plugin.saveData = async (data) => { files.set("plug/data.json", JSON.stringify(data)); };
  await plugin.onload();
  return { plugin, files, saved: () => files.get("plug/data.json") };
}

describe("settings file", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { setTimeout: (run: () => void) => { queueMicrotask(run); return 1; } });
    vi.stubGlobal("document", { body: { toggleClass: () => undefined } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("copies a file it cannot read before the first save over it", async () => {
    const half = SAVED.slice(0, 40);
    const x = await load(half);
    expect([...x.files]).toEqual([["plug/data.json", half]]);
    await x.plugin.saveSettings();
    await x.plugin.saveSettings();
    expect([...x.files].filter(([path]) => path.includes("unreadable")).map(([, text]) => text)).toEqual([half]);
  });

  it("leaves a file alone that can be neither read nor copied", async () => {
    const x = await load(SAVED, true);
    await x.plugin.saveSettings();
    expect([...x.files]).toEqual([["plug/data.json", SAVED]]);
  });

  it("takes the saved settings back when the file is whole again", async () => {
    const x = await load(SAVED.slice(0, 40));
    x.files.set("plug/data.json", SAVED);
    await x.plugin.saveSettings();
    expect([...x.files]).toEqual([["plug/data.json", SAVED]]);
    expect(x.plugin.settings.captureFolder).toBe("我的收藏");
    expect(x.plugin.settings.ai.secretName).toBe("my-key");
  });

  it("starts a new install without a copy", async () => {
    const x = await load(null);
    expect(x.files.size).toBe(0);
    await x.plugin.saveSettings();
    expect([...x.files.keys()]).toEqual(["plug/data.json"]);
  });

  const ADDRESS = "https://user:pw9@proxy.example/v1?key=abc";
  const entry = { at: 1, models: [{ id: "m" }] };

  it("keeps a saved AI address with credentials as it is, and says so once", async () => {
    Notice.shown.length = 0;
    const notices = () => Notice.shown.filter((text) => /凭据|credentials/.test(text)).length;
    const x = await load(JSON.stringify({ ai: { provider: "custom", model: "m", baseUrl: ADDRESS } }));
    expect(x.plugin.settings.ai.baseUrl).toBe(ADDRESS);
    expect(JSON.parse(x.saved()!)).toMatchObject({ ai: { baseUrl: ADDRESS } });
    expect(notices()).toBe(1);
    const again = await load(x.saved()!);
    expect(again.plugin.settings.ai.baseUrl).toBe(ADDRESS);
    expect(notices()).toBe(1);
    await load(JSON.stringify({ ai: { provider: "custom", model: "m", baseUrl: "https://proxy.example/v1?api-version=2026-01" } }));
    expect(notices()).toBe(1);
  });

  it("writes no credentials of an AI address in the model list, and still finds the list after a restart", async () => {
    const x = await load(JSON.stringify({
      ai: { provider: "custom", model: "m", baseUrl: ADDRESS },
      modelCache: { [`custom|${ADDRESS}`]: entry }
    }));
    const lists = () => JSON.stringify((JSON.parse(x.saved()!) as { modelCache: unknown }).modelCache);
    expect(JSON.parse(lists())).toEqual({ "custom|https://proxy.example/v1": entry });
    const again = await load(x.saved()!);
    expect(again.plugin.ai.cache.get(again.plugin.ai.provider(again.plugin.settings.ai))).toEqual(entry.models);
    // A list fetched for an address just typed.
    x.plugin.ai.cache.set(x.plugin.ai.provider({ provider: "custom", model: "m", baseUrl: "https://user:pw9@other.example/v1" }), entry.models);
    await x.plugin.saveSettings();
    expect(lists()).toContain("other.example");
    expect(lists()).not.toMatch(/user|pw9|abc/);
  });

  it("saves an address typed in the settings whole, the same one Check and an import use", async () => {
    const x = await load(SAVED);
    const tab = Object.assign(Object.create(EvidenceInboxSettingTab.prototype) as EvidenceInboxSettingTab, { owner: x.plugin, update: () => undefined });
    const typed = { provider: "custom", model: "m", baseUrl: ADDRESS };
    await tab.saveAi({ ...typed });
    expect(x.plugin.settings.ai).toEqual(typed);
    expect(x.plugin.ai.provider(x.plugin.settings.ai).baseUrl).toBe(x.plugin.ai.provider(typed).baseUrl);
    expect(aiAddressHasCredentials(x.plugin.settings, x.plugin.ai)).toBe(true);
    await tab.saveAi({ ...typed, baseUrl: "https://proxy.example/v1" });
    expect(aiAddressHasCredentials(x.plugin.settings, x.plugin.ai)).toBe(false);
  });
});
