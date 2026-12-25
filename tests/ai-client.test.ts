import { describe, expect, it, vi } from "vitest";
import { parseJsonObject } from "../src/network/ai-client";
import { normalizeKnowledgeCard } from "../src/core/knowledge-templates";

describe("AI response parsing", () => {
  it("accepts a fenced JSON object without trusting extra prose", () => {
    const parsed = parseJsonObject('```json\n{"insight":"核心"}\n```');
    expect(parsed).toEqual({ insight: "核心" });
  });

  it("normalizes missing fields into explicit review placeholders", () => {
    const card = normalizeKnowledgeCard({
      insight: "洞察",
      claims: [{ claim: "论点", evidence: "来源正文" }],
      templateFields: { painPoint: "痛点" }
    }, "creator");
    expect(card.insight).toBe("洞察");
    expect(card.templateFields.find((field) => field.key === "painPoint")?.value).toBe("痛点");
    expect(card.verificationNeeded.length).toBeGreaterThan(0);
  });

  it("rejects non-JSON model output", () => {
    expect(() => parseJsonObject("这里没有 JSON")).toThrow("AI 没有返回 JSON 对象");
  });
});

describe("AI address", () => {
  it.each([
    ["http://ai.example.test/v1", false],
    ["http://192.168.1.20:11434/v1", false],
    ["http://localhost:11434/v1", true],
    ["https://ai.example.test/v1", true]
  ])("sends to %s only when the address is safe", async (baseUrl, allowed) => {
    const { createAiClient } = await import("../src/ai/kit");
    const { aiIsConfigured, normalizeSettings } = await import("../src/settings");
    const request = vi.fn(async () => ({ status: 200, text: '{"choices":[{"message":{"content":"ok"}}]}' }));
    vi.stubGlobal("__obsidianRequestUrl", request);
    vi.stubGlobal("window", globalThis);
    const settings = normalizeSettings({ aiEnabled: true, ai: { provider: "custom", model: "demo", baseUrl } });
    const client = createAiClient({ getSecret: () => "fake-key-for-test" }, undefined);
    expect(aiIsConfigured(settings, client)).toBe(allowed);
    const reply = client.complete(settings.ai, { messages: [{ role: "user", content: "hi" }] } as never);
    if (allowed) await reply;
    else await expect(reply).rejects.toThrow(/HTTPS/);
    expect(request).toHaveBeenCalledTimes(allowed ? 1 : 0);
    vi.unstubAllGlobals();
  });
});
