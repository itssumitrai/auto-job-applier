import { describe, expect, it } from "vitest";
import { extensionMessageSchema, hubMessageSchema, methods } from "./index.ts";

describe("protocol", () => {
  it("parses extension and hub messages", () => {
    expect(
      extensionMessageSchema.parse({ type: "hello", protocolVersion: 1, extensionVersion: "0.1.0", browser: "chrome" })
        .type,
    ).toBe("hello");
    expect(hubMessageSchema.parse({ type: "request", id: "1", method: "snapshot", params: { tabId: 1 } }).type).toBe(
      "request",
    );
    expect(() => hubMessageSchema.parse({ type: "request", id: "1", method: "format_disk", params: {} })).toThrow();
  });

  it("applies defaults to confirm_submit so dry-run and timeouts are explicit", () => {
    const params = methods.confirm_submit.params.parse({ tabId: 1, summary: { title: "Engineer", fields: [] } });
    expect(params).toMatchObject({ dryRun: false, submitButtonId: null, timeoutMs: 900_000 });
  });
});
