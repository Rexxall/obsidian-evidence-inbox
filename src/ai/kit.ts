import { Notice, Platform, requestUrl } from "obsidian";
import {
  AiClient,
  ModelCache,
  nodeCliRunner,
  requestUrlTransport,
  type KeyStore,
  type ModelCacheData,
  type Transport
} from "../vendor/rex-ai-kit/index";
import { safeAiEndpoint, UNSAFE_AI_ADDRESS } from "../core/security";
import { AI_LANG } from "./lang";

export { AI_LANG, describeAiError } from "./lang";

/** Every request with a key or post text passes here, so an address typed in the settings cannot send them in the clear. */
function safeTransport(send: Transport): Transport {
  return async (request) => {
    if (!safeAiEndpoint(request.url)) throw new Error(UNSAFE_AI_ADDRESS);
    return send(request);
  };
}

/** Nothing here touches the network; requests start only from Check, Refresh or an import. */
export function createAiClient(keys: KeyStore, cache: ModelCacheData | undefined): AiClient {
  return new AiClient({
    keys,
    transport: safeTransport(requestUrlTransport(requestUrl)),
    cache: new ModelCache(cache),
    // Knowledge cards send text only, so Claude Code and Codex on this computer can write them.
    ...(Platform.isDesktopApp ? { cli: nodeCliRunner() } : {}),
    lang: AI_LANG,
    warn: (message) => new Notice(message, 15000)
  });
}
