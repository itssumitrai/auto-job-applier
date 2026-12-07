import { readFileSync } from "node:fs";
import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.ts";
import { SERVER_INSTRUCTIONS } from "./instructions.ts";

const TOKEN = "mcp-token";
const skillPath = new URL("../../../../plugin/skills/job-apply/SKILL.md", import.meta.url).pathname;
let core: ReturnType<typeof createTestCore>;
let app: FastifyInstance;
let client: Client;

async function connect(token = TOKEN): Promise<Client> {
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("not listening");
  const c = new Client({ name: "test", version: "0.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return c;
}

/** Calls a tool and parses its JSON text result. */
async function call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  const [content] = result.content as { type: string; text: string }[];
  if (result.isError) throw new Error(content?.text);
  return JSON.parse(content?.text ?? "null") as T;
}

beforeEach(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore(), skillPath });
  await app.listen({ host: "127.0.0.1", port: 0 });
  client = await connect();
});

afterEach(async () => {
  await client.close();
  await app.close();
  core.cleanup();
});

describe("MCP server", () => {
  it("rejects clients without the Hub token", async () => {
    await expect(connect("wrong")).rejects.toThrow();
  });

  it("sends the rules as server instructions and lists the tools", async () => {
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "profile_get",
        "answers_search",
        "answers_save",
        "resume_get_unparsed",
        "form_autofill",
        "form_submit",
      ]),
    );
  });

  it("reads and updates the profile, attributing changes to mcp", async () => {
    core.items.create("skill", { name: "Go" }, { source: "web" });
    await call("profile_update", { patch: { noticePeriod: "2 weeks" } });
    const data = await call<{ profile: { noticePeriod: string }; skill: { name: string }[] }>("profile_get", {
      sections: ["profile", "skill"],
    });
    expect(data.profile.noticePeriod).toBe("2 weeks");
    expect(data.skill.map((s) => s.name)).toEqual(["Go"]);
    expect(core.changeLog.list({ entity: "profile" })[0]?.source).toBe("mcp");
  });

  it("hides EEO details unless the user opted in", async () => {
    core.settings.update("eeo", { gender: "Woman" }, { source: "web" });
    const { eeo } = await call<{ eeo: Record<string, unknown> }>("profile_get", { sections: ["eeo"] });
    expect(eeo).not.toHaveProperty("gender");
    expect(eeo.instruction).toContain("decline");
  });

  it("saves answers and finds them again by similar wording", async () => {
    await call("answers_save", { question: "Do you require visa sponsorship?", answer: false, answerType: "boolean" });
    const matches = await call<{ answer: unknown; match: string }[]>("answers_search", {
      question: "Do you need visa sponsorship to work here?",
    });
    expect(matches[0]).toMatchObject({ answer: false, match: "similar" });
    expect(core.answers.list()[0]?.source).toBe("mcp");
  });

  it("reports tool validation errors without crashing", async () => {
    await expect(call("profile_update", { patch: { email: "nope" } })).rejects.toThrow();
    await expect(call("profile_item_add", { kind: "hobby", data: {} })).rejects.toThrow();
  });

  it("imports a resume through the client's own LLM: text → preview → apply", async () => {
    const doc = core.documents.add(
      {
        kind: "resume",
        filename: "cv.txt",
        mimeType: "text/plain",
        content: Buffer.from("Ada Lovelace\nada@example.com"),
      },
      { source: "web" },
    );
    const unparsed = await call<{ documentId: string; text: string; schema: object }>("resume_get_unparsed");
    expect(unparsed).toMatchObject({ documentId: doc.id, text: "Ada Lovelace\nada@example.com" });
    expect(unparsed.schema).toHaveProperty("properties");

    const resume = {
      ...Object.fromEntries(Object.keys((unparsed.schema as { properties: object }).properties).map((k) => [k, null])),
      firstName: "Ada",
      email: "ada@example.com",
      experience: [
        {
          company: "Engines",
          title: "Engineer",
          location: null,
          startDate: "2020",
          endDate: null,
          isCurrent: true,
          description: null,
          highlights: [],
        },
      ],
      education: [],
      skills: [],
      projects: [],
      certifications: [],
      languages: [],
    };
    const preview = await call<{ previewId: string; plan: { profile: { field: string }[] } }>(
      "profile_import_preview",
      {
        resume,
      },
    );
    expect(preview.plan.profile.map((p) => p.field).sort()).toEqual(["email", "firstName"]);

    const applied = await call<{ changedFields: string[]; createdItems: number }>("profile_import_apply", {
      previewId: preview.previewId,
      profileFields: ["firstName"],
      items: { experience: [0] },
    });
    expect(applied).toEqual({ changedFields: ["firstName"], createdItems: 1 });
    expect(core.profile.get()).toMatchObject({ firstName: "Ada", email: null });

    const again = await call<{ error: string }>("profile_import_apply", {
      previewId: preview.previewId,
      profileFields: [],
      items: {},
    });
    expect(again.error).toContain("expired");
  });

  it("serves resources and prompts", async () => {
    core.answers.save({ question: "Q?", answer: "A" }, { source: "web" });
    const res = await client.readResource({ uri: "aja://answers" });
    expect(JSON.parse((res.contents[0] as { text: string }).text)).toEqual([{ question: "Q?", answer: "A" }]);

    const guide = await client.getPrompt({ name: "job-apply-guide" });
    const text = (guide.messages[0]?.content as { text: string } | undefined)?.text ?? "";
    expect(text).toContain("answers_search");
    expect(text).not.toMatch(/^---/);
  });

  it("keeps the skill and server instructions in agreement on the core rules", () => {
    const skill = readFileSync(skillPath, "utf8");
    for (const phrase of [
      "Never fabricate",
      "answers_search",
      "answers_save",
      "confirmation",
      "form_submit",
      "CAPTCHA",
    ]) {
      expect(skill).toContain(phrase);
      expect(SERVER_INSTRUCTIONS).toContain(phrase);
    }
  });
});
