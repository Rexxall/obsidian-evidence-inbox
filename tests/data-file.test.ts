import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EvidenceInboxPlugin from "../src/main";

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

  it("writes no credentials of an AI address, neither in the address nor in the model list", async () => {
    const entry = { at: 1, models: [{ id: "m" }] };
    const x = await load(JSON.stringify({
      ai: { provider: "custom", model: "m", baseUrl: "https://user:pw@proxy.example/v1?key=abc" },
      modelCache: { "custom|https://user:pw@proxy.example/v1?key=abc": entry }
    }));
    expect(x.saved()).not.toMatch(/alice|pw9|abc/);
    expect(JSON.parse(x.saved()!)).toMatchObject({ ai: { baseUrl: "https://proxy.example/v1" }, modelCache: { "custom|https://proxy.example/v1": entry } });
    // A list fetched while the settings page still holds the address as typed.
    x.plugin.ai.cache.set(x.plugin.ai.provider({ provider: "custom", model: "m", baseUrl: "https://user:pw@other.example/v1" }), entry.models);
    await x.plugin.saveSettings();
    expect(x.saved()).toContain("other.example");
    expect(x.saved()).not.toMatch(/alice|pw9/);
  });
});
