import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import type { Method, MethodParams } from "@aja/protocol";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";
import { ExtensionBridge, ExtensionUnavailableError } from "../bridge/bridge.ts";

const TOKEN = "mcp-token";

/** Stands in for the extension: records requests and answers from `handlers`. */
class FakeBridge extends ExtensionBridge {
  connected = true;
  calls: { method: Method; params: unknown }[] = [];
  handlers: Partial<Record<Method, (params: never) => unknown>> = {};

  override status() {
    return { connected: this.connected, extensionVersion: "0.1.0", connectedAt: null };
  }

  override request<M extends Method>(method: M, params: MethodParams<M>): Promise<never> {
    if (!this.connected) return Promise.reject(new ExtensionUnavailableError());
    this.calls.push({ method, params });
    const handler = this.handlers[method] as ((p: MethodParams<M>) => unknown) | undefined;
    if (!handler) return Promise.reject(new Error(`unexpected ${method}`));
    return Promise.resolve(handler(params) as never);
  }
}

let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;
let client: Client;
let bridge: FakeBridge;

async function call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const [content] = result.content as { type: string; text: string }[];
  return { isError: Boolean(result.isError), data: JSON.parse(content?.text ?? "null") as T };
}

const field = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id,
  frameId: 0,
  label,
  name: null,
  placeholder: null,
  autocomplete: null,
  type: "text",
  required: false,
  options: [],
  section: null,
  currentValue: null,
  error: null,
  ...extra,
});

const form = (fields: ReturnType<typeof field>[], blockers: unknown[] = []) => ({
  url: "https://boards.greenhouse.io/acme/jobs/1",
  title: "Apply",
  ats: "greenhouse",
  step: null,
  fields,
  buttons: [{ id: "b1", label: "Submit Application", kind: "submit" }],
  blockers,
  errors: [],
});

beforeEach(async () => {
  core = createTestCore();
  bridge = new FakeBridge();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore(), bridge });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("not listening");
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
    }),
  );
});

afterEach(async () => {
  await client.close();
  await app.close();
  core.cleanup();
});

describe("browser tools", () => {
  it("explains when the extension isn't connected", async () => {
    bridge.connected = false;
    expect((await call("browser_status")).data).toMatchObject({ connected: false, tabs: [] });
    const open = await call("browser_open", { url: "https://example.com" });
    expect(open.isError).toBe(true);
    expect(open.data).toMatchObject({ error: expect.stringContaining("not connected") });
  });

  it("autofills from the latest profile and answers, uploads the resume, and reports the rest", async () => {
    core.profile.update({ firstName: "Ada", email: "ada@example.com" }, { source: "web" });
    core.answers.save({ question: "How did you hear about us?", answer: "LinkedIn" }, { source: "web" });
    const resume = core.documents.add(
      { kind: "resume", filename: "cv.pdf", mimeType: "application/pdf", content: Buffer.from("%PDF") },
      { source: "web" },
    );
    bridge.handlers.snapshot = () =>
      form([
        field("f1", "First Name"),
        field("f2", "Email", { type: "email" }),
        field("f3", "Resume/CV", { type: "file" }),
        field("f4", "How did you hear about us?"),
        field("f5", "Why Acme?", { type: "textarea", required: true }),
        field("f1", "Last Name", { frameId: 3 }),
      ]);
    bridge.handlers.fill = (p: MethodParams<"fill">) =>
      p.fills.map((f) => ({ fieldId: f.fieldId, ok: true, error: null, valueAfter: f.value }));
    bridge.handlers.upload = () => ({ ok: true, error: null });

    const { data } = await call<{
      filled: { fieldId: string; source: string }[];
      unresolved: { fieldId: string; reason: string }[];
    }>("form_autofill", { tabId: 1, company: "Acme" });

    expect(data.filled.map((f) => [f.fieldId, f.source])).toEqual([
      ["f1", "profile"],
      ["f2", "profile"],
      ["f3", "document"],
      ["f4", "answer"],
    ]);
    // Iframe fields get frame-prefixed ids; the profile has no last name, so it's unresolved.
    expect(data.unresolved.map((u) => u.fieldId)).toEqual(["f5", "3:f1"]);

    const upload = bridge.calls.find((c) => c.method === "upload")?.params as MethodParams<"upload">;
    expect(upload).toMatchObject({
      fieldId: "f3",
      file: { name: "cv.pdf", base64: Buffer.from("%PDF").toString("base64") },
    });
    expect(resume.id).toBeTruthy();
    expect(core.answers.list()[0]?.lastUsedAt).toBeInstanceOf(Date);
  });

  it("routes frame-prefixed ids to the right frame", async () => {
    bridge.handlers.fill = (p: MethodParams<"fill">) =>
      p.fills.map((f) => ({ fieldId: f.fieldId, ok: true, error: null, valueAfter: f.value }));
    const { data } = await call<{ fieldId: string }[]>("form_fill", {
      tabId: 1,
      fills: [{ fieldId: "3:f1", value: "Lovelace" }],
    });
    expect(data[0]?.fieldId).toBe("3:f1");
    expect(bridge.calls[0]?.params).toMatchObject({ fills: [{ fieldId: "f1", frameId: 3, value: "Lovelace" }] });
  });

  it("stops at blockers instead of filling", async () => {
    bridge.handlers.snapshot = () => form([field("f1", "First Name")], [{ kind: "captcha", detail: "CAPTCHA" }]);
    const { data } = await call("form_autofill", { tabId: 1 });
    expect(data).toMatchObject({ blockers: [{ kind: "captcha" }] });
    expect(bridge.calls.map((c) => c.method)).toEqual(["snapshot"]);
  });

  describe("form_submit", () => {
    beforeEach(() => {
      bridge.handlers.confirm_submit = () => ({ decision: "submitted", note: null });
    });

    it("refuses while required fields are empty", async () => {
      bridge.handlers.snapshot = () => form([field("f1", "First Name", { required: true })]);
      expect((await call("form_submit", { tabId: 1, jobTitle: "Engineer" })).data).toMatchObject({
        decision: "incomplete",
        missing: [{ fieldId: "f1" }],
      });
      expect(bridge.calls.some((c) => c.method === "confirm_submit")).toBe(false);
    });

    it("asks the user to confirm, with a readable summary and the current dry-run setting", async () => {
      core.settings.update("app", { dryRun: true }, { source: "web" });
      bridge.handlers.snapshot = () =>
        form([
          field("f1", "First Name", { currentValue: "Ada", required: true }),
          field("f2", "Authorized?", { type: "select", currentValue: "1", options: [{ value: "1", label: "Yes" }] }),
          field("f3", "Optional"),
        ]);
      const { data } = await call("form_submit", { tabId: 1, jobTitle: "Engineer", company: "Acme" });
      expect(data).toEqual({ decision: "submitted", note: null });
      expect(bridge.calls.find((c) => c.method === "confirm_submit")?.params).toMatchObject({
        dryRun: true,
        submitButtonId: "b1",
        summary: {
          title: "Engineer",
          company: "Acme",
          fields: [
            { label: "First Name", value: "Ada" },
            { label: "Authorized?", value: "Yes" },
          ],
        },
      });
    });
  });
});

describe("LinkedIn jobs", () => {
  it("resolves the application page in a background tab and queue_next stops asking for it", async () => {
    const { job } = core.jobs.add(
      {
        source: "linkedin",
        listingUrl: "https://www.linkedin.com/jobs/view/41",
        canonicalUrl: "https://www.linkedin.com/jobs/view/41",
        status: "queued",
      },
      { source: "web" },
    );
    bridge.handlers.open_tab = () => ({ tabId: 9 });
    bridge.handlers.close_tab = () => ({ ok: true });
    bridge.handlers.apply_target = () => ({
      kind: "external",
      url: "https://jobs.lever.co/acme/123e4567-e89b-12d3-a456-426614174000/apply",
    });

    const resolved = await call("job_resolve_apply", { jobId: job.id });
    expect(resolved.data).toMatchObject({ kind: "external", ats: "lever" });
    expect(bridge.calls[0]).toEqual({
      method: "open_tab",
      params: { url: "https://www.linkedin.com/jobs/view/41", active: false },
    });
    expect(bridge.calls.at(-1)?.method).toBe("close_tab");

    const next = await call<{ job: { url: string; needsApplyUrl: boolean } }>("queue_next");
    expect(next.data.job).toMatchObject({ url: expect.stringContaining("jobs.lever.co"), needsApplyUrl: false });
  });

  it("won't add LinkedIn searches until the user opts in", async () => {
    const search = "https://www.linkedin.com/jobs/search/?keywords=go";
    expect((await call("scan_source_add", { url: search })).data).toMatchObject({
      error: expect.stringContaining("off"),
    });
    const rest = await app.inject({
      method: "POST",
      url: "/api/scan-sources",
      headers: { authorization: `Bearer ${TOKEN}` },
      payload: { url: search },
    });
    expect(rest.json()).toMatchObject({ error: "linkedin_disabled" });
    expect(core.scanSources.list()).toHaveLength(0);
  });
});
