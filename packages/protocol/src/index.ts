import { fieldValueSchema, formSnapshotSchema } from "@aja/form-engine";
import { z } from "zod";

/*
 * Messages between the Hub and the Chrome extension over the WebSocket at /ws/ext. The Hub sends requests; the
 * extension answers each with a response carrying the same id, and pushes events on its own.
 */

export const PROTOCOL_VERSION = 1;

const tabId = z.number().int();

/** Every command the Hub can send, with its params and result schemas. */
export const methods = {
  list_tabs: {
    params: z.object({}),
    result: z.array(z.object({ tabId, url: z.string(), title: z.string(), controlled: z.boolean() })),
  },
  open_tab: {
    params: z.object({ url: z.url(), active: z.boolean().default(true) }),
    result: z.object({ tabId }),
  },
  close_tab: { params: z.object({ tabId }), result: z.object({ ok: z.literal(true) }) },
  page_text: {
    params: z.object({ tabId }),
    result: z.object({ url: z.string(), title: z.string(), text: z.string() }),
  },
  snapshot: { params: z.object({ tabId }), result: formSnapshotSchema },
  fill: {
    params: z.object({
      tabId,
      fills: z.array(z.object({ fieldId: z.string(), frameId: z.number().int().default(0), value: fieldValueSchema })),
    }),
    result: z.array(
      z.object({
        fieldId: z.string(),
        ok: z.boolean(),
        error: z.string().nullable().default(null),
        valueAfter: fieldValueSchema.default(null),
      }),
    ),
  },
  upload: {
    params: z.object({
      tabId,
      fieldId: z.string(),
      frameId: z.number().int().default(0),
      file: z.object({ name: z.string(), mimeType: z.string(), base64: z.string() }),
    }),
    result: z.object({ ok: z.boolean(), error: z.string().nullable().default(null) }),
  },
  /** Clicks navigation buttons. The extension refuses submit buttons: submitting only happens via confirm_submit. */
  click: {
    params: z.object({ tabId, elementId: z.string(), frameId: z.number().int().default(0) }),
    result: z.object({ ok: z.boolean(), error: z.string().nullable().default(null) }),
  },
  screenshot: { params: z.object({ tabId }), result: z.object({ dataUrl: z.string() }) },
  /** Job cards on a search results page (LinkedIn), after scrolling so every card renders. */
  job_cards: {
    params: z.object({ tabId }),
    result: z.object({
      jobs: z.array(
        z.object({
          externalId: z.string(),
          url: z.string(),
          title: z.string().nullable(),
          company: z.string().nullable(),
          location: z.string().nullable(),
          easyApply: z.boolean(),
        }),
      ),
      unrendered: z.number().int(),
      hasNext: z.boolean(),
    }),
  },
  /**
   * Where a LinkedIn job page's Apply button leads. When the page doesn't say, the extension clicks it and reads the
   * tab it opens, then closes that tab. Never applies: it only finds the company's application page.
   */
  apply_target: {
    params: z.object({ tabId }),
    result: z.object({ kind: z.enum(["easy_apply", "external", "none"]), url: z.string().nullable() }),
  },
  /**
   * Shows the confirm bar with a summary and waits for the user. Only on the user's click does the extension press
   * the page's submit button itself. Never submits in dry-run mode.
   */
  confirm_submit: {
    params: z.object({
      tabId,
      submitButtonId: z.string().nullable().default(null),
      dryRun: z.boolean().default(false),
      summary: z.object({
        title: z.string(),
        company: z.string().nullable().default(null),
        fields: z.array(z.object({ label: z.string(), value: z.string() })),
      }),
      timeoutMs: z
        .number()
        .int()
        .positive()
        .default(15 * 60 * 1000),
    }),
    result: z.object({
      decision: z.enum(["submitted", "rejected", "timeout", "dry_run"]),
      note: z.string().nullable().default(null),
    }),
  },
} as const;

export type Method = keyof typeof methods;
export type MethodParams<M extends Method> = z.input<(typeof methods)[M]["params"]>;
export type MethodResult<M extends Method> = z.infer<(typeof methods)[M]["result"]>;

export const methodSchema = z.enum(Object.keys(methods) as [Method, ...Method[]]);

export const requestMessageSchema = z.object({
  type: z.literal("request"),
  id: z.string(),
  method: methodSchema,
  params: z.unknown(),
});
export type RequestMessage = z.infer<typeof requestMessageSchema>;

export const responseMessageSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.string().optional(),
});
export type ResponseMessage = z.infer<typeof responseMessageSchema>;

export const helloMessageSchema = z.object({
  type: z.literal("hello"),
  protocolVersion: z.number().int(),
  extensionVersion: z.string(),
  browser: z.string(),
});

export const eventMessageSchema = z.object({
  type: z.literal("event"),
  event: z.enum(["tab_closed", "user_takeover", "log"]),
  data: z.record(z.string(), z.unknown()).default({}),
});
export type EventMessage = z.infer<typeof eventMessageSchema>;

/** Sent by the Hub after a successful pairing; the extension stores the token and reconnects with it. */
export const pairedMessageSchema = z.object({ type: z.literal("paired"), token: z.string() });

export const extensionMessageSchema = z.discriminatedUnion("type", [
  helloMessageSchema,
  responseMessageSchema,
  eventMessageSchema,
]);
export type ExtensionMessage = z.infer<typeof extensionMessageSchema>;

export const hubMessageSchema = z.discriminatedUnion("type", [requestMessageSchema, pairedMessageSchema]);
export type HubMessage = z.infer<typeof hubMessageSchema>;
