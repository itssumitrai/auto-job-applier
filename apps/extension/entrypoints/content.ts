import { defineContentScript } from "wxt/utils/define-content-script";
import { createFrameHandler } from "../src/dom/handler.ts";

/**
 * Injected on demand (never automatically) into tabs the Hub controls, in every frame. Exposes a handler on the
 * isolated world's global so the background can call it through chrome.scripting.executeScript.
 */
export default defineContentScript({
  registration: "runtime",
  main() {
    const scope = globalThis as { __aja?: ReturnType<typeof createFrameHandler> };
    scope.__aja ??= createFrameHandler(document);
  },
});
