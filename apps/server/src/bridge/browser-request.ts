import { type BrowserRequest, RetryLaterError } from "@aja/scanner";
import { type ExtensionBridge, ExtensionUnavailableError } from "./bridge.ts";

/** The bridge as the scanner sees it: a closed browser means "try again later", not a failed scan. */
export function browserRequest(bridge: ExtensionBridge): BrowserRequest {
  return async (method, params) => {
    try {
      return await bridge.request(method, params);
    } catch (error) {
      if (error instanceof ExtensionUnavailableError) throw new RetryLaterError(error.message);
      throw error;
    }
  };
}
