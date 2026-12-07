import { itemKindSchema, itemKinds, patchSchemaOf, preferencesSchema, profilePatchSchema } from "@aja/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { json, MCP, type McpContext } from "./context.ts";

const sections = ["profile", ...itemKinds, "preferences", "eeo", "documents"] as const;
type Section = (typeof sections)[number];

/** Everything the LLM needs to fill an application, read fresh from the database. */
export function readProfile(ctx: McpContext, wanted: readonly Section[] = sections) {
  const { core } = ctx;
  const out: Record<string, unknown> = {};
  for (const section of wanted) {
    if (section === "profile") out.profile = core.profile.get();
    else if (section === "preferences") out.preferences = core.settings.get("preferences");
    else if (section === "eeo") {
      const eeo = core.settings.get("eeo");
      // Without opt-in the LLM must answer "decline to self-identify"; don't hand it the values.
      out.eeo = eeo.optIn ? eeo : { optIn: false, instruction: "Choose 'decline to self-identify' on EEO questions." };
    } else if (section === "documents") {
      out.documents = core.documents
        .list()
        .map(({ id, kind, filename, isDefault }) => ({ id, kind, filename, isDefault }));
    } else {
      out[section] = core.items.list(section).map(({ id, data }) => ({ id, ...data }));
    }
  }
  return out;
}

export function registerProfileTools(server: McpServer, ctx: McpContext): void {
  const { core } = ctx;

  server.registerTool(
    "profile_get",
    {
      title: "Get profile",
      description:
        "Read the user's current profile: personal/contact details, work authorization, salary, experience, education, " +
        "skills, projects, certifications, languages, job preferences, EEO stance and documents. Pass `sections` to " +
        "fetch only some. Always call this rather than relying on earlier answers; the user may have edited data.",
      inputSchema: { sections: z.array(z.enum(sections)).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ sections: wanted }) => json(readProfile(ctx, wanted)),
  );

  server.registerTool(
    "profile_update",
    {
      title: "Update profile",
      description:
        "Change top-level profile fields (e.g. phone, noticePeriod, workAuthorization, salaryExpectation). Nested " +
        "objects (address, links) and lists are replaced wholesale, so send the full value. Only use when the user " +
        "asked for or confirmed the change.",
      inputSchema: { patch: z.record(z.string(), z.unknown()) },
    },
    async ({ patch }) => {
      const result = core.profile.update(profilePatchSchema.parse(patch), MCP);
      return json({ changed: result.changed, profile: result.profile });
    },
  );

  server.registerTool(
    "profile_item_add",
    {
      title: "Add profile entry",
      description: `Add an entry to a list section (${itemKinds.join(", ")}). Dates are YYYY, YYYY-MM or YYYY-MM-DD.`,
      inputSchema: { kind: itemKindSchema, data: z.record(z.string(), z.unknown()) },
    },
    async ({ kind, data }) => {
      const item = core.items.create(kind, data, MCP);
      return json({ id: item.id, ...item.data });
    },
  );

  server.registerTool(
    "profile_item_update",
    {
      title: "Update profile entry",
      description: "Change fields of an existing list entry; omitted fields are kept.",
      inputSchema: { kind: itemKindSchema, id: z.string(), patch: z.record(z.string(), z.unknown()) },
    },
    async ({ kind, id, patch }) => {
      const item = core.items.update(kind, id, patch, MCP);
      return json({ id: item.id, ...item.data });
    },
  );

  server.registerTool(
    "profile_item_remove",
    {
      title: "Remove profile entry",
      description: "Delete a list entry. Only when the user asked for it.",
      inputSchema: { kind: itemKindSchema, id: z.string() },
      annotations: { destructiveHint: true },
    },
    async ({ kind, id }) => {
      core.items.remove(kind, id, MCP);
      return json({ removed: id });
    },
  );

  server.registerTool(
    "preferences_update",
    {
      title: "Update job preferences",
      description:
        "Change job search preferences (targetTitles, keywords, excludeKeywords, excludeCompanies, locations, " +
        "workplaceTypes, minSalary, salaryCurrency, seniority, dailyApplicationCap). Lists are replaced wholesale.",
      inputSchema: { patch: z.record(z.string(), z.unknown()) },
    },
    async ({ patch }) => json(core.settings.update("preferences", patchSchemaOf(preferencesSchema).parse(patch), MCP)),
  );

  server.registerTool(
    "changes_recent",
    {
      title: "Recent changes",
      description: "The latest changes to the user's data and who made them (web app, mcp, resume import).",
      inputSchema: { limit: z.number().int().positive().max(200).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => json(core.changeLog.list({ limit: limit ?? 30 })),
  );
}
