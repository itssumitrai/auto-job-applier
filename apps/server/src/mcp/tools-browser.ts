import type { Core } from "@aja/core";
import { type FieldValue, type FillContext, type FindAnswer, type FormSnapshot, planAutofill } from "@aja/form-engine";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ExtensionUnavailableError } from "../bridge/bridge.ts";
import { json, type McpContext } from "./context.ts";

const tabId = z.number().int().describe("Tab id from browser_open or browser_status");
const fieldValue = z.union([z.string(), z.array(z.string()), z.boolean(), z.null()]);

/*
 * Field and button ids are per frame in the extension. Tools expose one flat id space: "<frameId>:<id>" for fields
 * and buttons inside iframes, the plain id in the top frame.
 */
const toPublicId = (frameId: number, id: string) => (frameId === 0 ? id : `${frameId}:${id}`);
function fromPublicId(publicId: string): { frameId: number; id: string } {
  const match = publicId.match(/^(\d+):(.+)$/);
  return match ? { frameId: Number(match[1]), id: match[2] ?? publicId } : { frameId: 0, id: publicId };
}

async function snapshot(ctx: McpContext, tab: number): Promise<FormSnapshot> {
  const snap = await ctx.bridge.request("snapshot", { tabId: tab });
  return { ...snap, fields: snap.fields.map((f) => ({ ...f, id: toPublicId(f.frameId, f.id) })) };
}

/** Everything the planner needs, read fresh for every call (invariant: latest data always). */
export function fillContext(core: Core, company?: string, jobCountry?: string): FillContext {
  return {
    profile: core.profile.get(),
    experience: core.items.list("experience").map((i) => i.data),
    education: core.items.list("education").map((i) => i.data),
    eeo: core.settings.get("eeo"),
    defaultResumeId: core.documents.getDefault("resume")?.id ?? null,
    defaultCoverLetterId: core.documents.getDefault("cover_letter")?.id ?? null,
    company,
    jobCountry,
  };
}

export function answerLookup(core: Core, company?: string): FindAnswer {
  return (question) => {
    const matches = core.answers.search(question, { company, limit: 3 });
    const exact = matches.find((m) => m.match === "exact");
    return {
      exact: exact ? { id: exact.answer.id, answer: exact.answer.answer } : undefined,
      similar: matches
        .filter((m) => m.match === "similar")
        .map((m) => ({ id: m.answer.id, question: m.answer.question, answer: m.answer.answer, score: m.score })),
    };
  };
}

async function fill(ctx: McpContext, tab: number, fills: { fieldId: string; value: FieldValue }[]) {
  const results = await ctx.bridge.request("fill", {
    tabId: tab,
    fills: fills.map(({ fieldId, value }) => {
      const { frameId, id } = fromPublicId(fieldId);
      return { fieldId: id, frameId, value };
    }),
  });
  return results.map((r, i) => ({ ...r, fieldId: fills[i]?.fieldId ?? r.fieldId }));
}

async function upload(ctx: McpContext, tab: number, fieldId: string, documentId: string) {
  const doc = ctx.core.documents.list().find((d) => d.id === documentId);
  if (!doc) return { ok: false, error: `Unknown document ${documentId}; see documents_list` };
  const { frameId, id } = fromPublicId(fieldId);
  return ctx.bridge.request(
    "upload",
    {
      tabId: tab,
      fieldId: id,
      frameId,
      file: {
        name: doc.filename,
        mimeType: doc.mimeType,
        base64: ctx.core.documents.readContent(doc.id).toString("base64"),
      },
    },
    60_000,
  );
}

const display = (field: FormSnapshot["fields"][number]): string | null => {
  const v = field.currentValue;
  if (v === null || v === "" || (Array.isArray(v) && v.length === 0)) return null;
  const label = (value: string) => field.options.find((o) => o.value === value)?.label ?? value;
  if (Array.isArray(v)) return v.map(label).join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return field.options.length ? label(v) : v;
};

/** Wraps a tool so a missing extension becomes a helpful message instead of a protocol error. */
function guarded<A>(handler: (args: A) => Promise<ReturnType<typeof json>>) {
  return async (args: A) => {
    try {
      return await handler(args);
    } catch (error) {
      if (error instanceof ExtensionUnavailableError) {
        return { ...json({ error: error.message }), isError: true };
      }
      throw error;
    }
  };
}

export function registerBrowserTools(server: McpServer, ctx: McpContext): void {
  const { core, bridge } = ctx;

  server.registerTool(
    "browser_status",
    {
      title: "Browser status",
      description:
        "Whether the Chrome extension is connected, and the open tabs (`controlled` = opened by these tools).",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const status = bridge.status();
      if (!status.connected) return json({ ...status, tabs: [], hint: new ExtensionUnavailableError().message });
      return json({ ...status, tabs: await bridge.request("list_tabs", {}) });
    },
  );

  server.registerTool(
    "browser_open",
    {
      title: "Open a page",
      description: "Open a URL (job posting or application form) in a new Chrome tab. Returns its tabId.",
      inputSchema: { url: z.url() },
    },
    guarded(async ({ url }: { url: string }) => json(await bridge.request("open_tab", { url }, 60_000))),
  );

  server.registerTool(
    "page_read",
    {
      title: "Read page text",
      description: "The page's readable text: job description, confirmation message, or instructions.",
      inputSchema: { tabId },
      annotations: { readOnlyHint: true },
    },
    guarded(async (args: { tabId: number }) => json(await bridge.request("page_text", args))),
  );

  server.registerTool(
    "form_snapshot",
    {
      title: "Read the form",
      description:
        "Every visible form field (id, label, type, options, required, current value, validation error), buttons, " +
        "blockers (CAPTCHA, login) and step. Take a new snapshot after navigating or when the page changes.",
      inputSchema: { tabId },
      annotations: { readOnlyHint: true },
    },
    guarded(async (args: { tabId: number }) => json(await snapshot(ctx, args.tabId))),
  );

  server.registerTool(
    "form_autofill",
    {
      title: "Autofill from profile",
      description:
        "Fill every field the profile and exact saved answers cover, without guessing, and attach the default " +
        "resume. Returns `filled`, `kept` (already had a value), `failed`, and `unresolved` fields with the reason " +
        "and similar saved answers — handle those with answers_search, the user, then form_fill. Start here on " +
        "each form page.",
      inputSchema: {
        tabId,
        company: z.string().optional().describe("Hiring company, for company-specific answers"),
        jobCountry: z.string().optional().describe("Country of the job, for work-authorization questions"),
      },
    },
    guarded(async ({ tabId: tab, company, jobCountry }: { tabId: number; company?: string; jobCountry?: string }) => {
      const snap = await snapshot(ctx, tab);
      if (snap.blockers.length) return json({ blockers: snap.blockers, hint: "Ask the user to resolve these first." });
      const plan = planAutofill(snap, fillContext(core, company, jobCountry), answerLookup(core, company));

      // Uploads first: sites that parse the resume (Lever, Ashby) pre-fill fields from it, and the profile values
      // filled afterwards should win.
      const failed: { fieldId: string; label: string; error: string | null }[] = [];
      for (const f of plan.fills.filter((f) => f.documentId)) {
        const r = await upload(ctx, tab, f.fieldId, f.documentId as string);
        if (!r.ok) failed.push({ fieldId: f.fieldId, label: f.label, error: r.error });
      }
      const values = plan.fills.filter((f) => !f.documentId);
      const results = values.length ? await fill(ctx, tab, values) : [];
      results.forEach((r, i) => {
        if (!r.ok) failed.push({ fieldId: r.fieldId, label: values[i]?.label ?? "", error: r.error });
      });
      const failedIds = new Set(failed.map((f) => f.fieldId));
      const filled = plan.fills.filter((f) => !failedIds.has(f.fieldId));
      for (const f of filled) if (f.answerId) core.answers.markUsed(f.answerId);

      return json({
        filled: filled.map(({ fieldId, label, value, source, documentId }) => ({
          fieldId,
          label,
          value: documentId ? `document ${documentId}` : value,
          source,
        })),
        kept: plan.kept,
        failed,
        unresolved: plan.unresolved,
        buttons: snap.buttons,
        step: snap.step,
      });
    }),
  );

  server.registerTool(
    "form_fill",
    {
      title: "Fill fields",
      description:
        "Set specific fields, by id from form_snapshot. For select/radio pass the option `value`; checkbox groups " +
        "take a list; checkboxes take true/false. Only use values from the tools or that the user gave you. " +
        "Returns each field's value after filling so you can verify it.",
      inputSchema: { tabId, fills: z.array(z.object({ fieldId: z.string(), value: fieldValue })).min(1) },
    },
    guarded(async ({ tabId: tab, fills }: { tabId: number; fills: { fieldId: string; value: FieldValue }[] }) =>
      json(await fill(ctx, tab, fills)),
    ),
  );

  server.registerTool(
    "form_upload",
    {
      title: "Attach a document",
      description: "Attach a stored document (id from documents_list) to a file field.",
      inputSchema: { tabId, fieldId: z.string(), documentId: z.string() },
    },
    guarded(async ({ tabId: tab, fieldId, documentId }: { tabId: number; fieldId: string; documentId: string }) =>
      json(await upload(ctx, tab, fieldId, documentId)),
    ),
  );

  server.registerTool(
    "page_click",
    {
      title: "Click a button",
      description:
        "Click a button by id from form_snapshot, e.g. Next/Continue, 'Add another'. Submit buttons are refused; " +
        "use form_submit so the user can confirm.",
      inputSchema: { tabId, elementId: z.string() },
    },
    guarded(async ({ tabId: tab, elementId }: { tabId: number; elementId: string }) =>
      json(await bridge.request("click", { tabId: tab, elementId })),
    ),
  );

  server.registerTool(
    "page_screenshot",
    {
      title: "Screenshot",
      description: "A PNG of the visible part of the tab, for when the form structure is unclear.",
      inputSchema: { tabId },
      annotations: { readOnlyHint: true },
    },
    guarded(async (args: { tabId: number }) => {
      const { dataUrl } = await bridge.request("screenshot", args);
      return {
        content: [{ type: "image" as const, mimeType: "image/png", data: dataUrl.replace(/^data:[^,]+,/, "") }],
      };
    }),
  );

  server.registerTool(
    "form_submit",
    {
      title: "Ask the user to submit",
      description:
        "Shows the user a review of the filled form in the browser and waits for them to click Submit there. You " +
        "cannot submit without that click. Call only when every required field is filled and the user has seen " +
        "your answers. Returns `submitted`, `rejected` (with the user's note on what to change), `timeout`, or " +
        "`dry_run` (dry-run mode is on; nothing was submitted).",
      inputSchema: {
        tabId,
        jobTitle: z.string(),
        company: z.string().optional(),
        submitButtonId: z.string().optional().describe("The submit button's id from form_snapshot, if known"),
      },
    },
    guarded(
      async ({
        tabId: tab,
        jobTitle,
        company,
        submitButtonId,
      }: {
        tabId: number;
        jobTitle: string;
        company?: string;
        submitButtonId?: string;
      }) => {
        const snap = await snapshot(ctx, tab);
        if (snap.blockers.length) return json({ decision: "blocked", blockers: snap.blockers });
        const missing = snap.fields.filter((f) => f.required && display(f) === null && f.type !== "file");
        if (missing.length) {
          return json({ decision: "incomplete", missing: missing.map(({ id, label }) => ({ fieldId: id, label })) });
        }
        const fields = snap.fields.flatMap((f) => {
          const value = display(f);
          return value === null ? [] : [{ label: f.label || f.name || f.id, value }];
        });
        // Read on every call so turning dry run on in the web app takes effect immediately.
        const { dryRun } = core.settings.get("app");
        const timeoutMs = 15 * 60 * 1000;
        const result = await bridge.request(
          "confirm_submit",
          {
            tabId: tab,
            submitButtonId: submitButtonId ?? snap.buttons.find((b) => b.kind === "submit")?.id ?? null,
            dryRun,
            summary: { title: jobTitle, company: company ?? null, fields },
            timeoutMs,
          },
          timeoutMs + 30_000,
        );
        return json(result);
      },
    ),
  );
}
