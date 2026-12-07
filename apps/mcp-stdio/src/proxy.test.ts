import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { buildApp } from "@aja/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TOKEN = "stdio-token";
let core: ReturnType<typeof createTestCore>;
let app: Awaited<ReturnType<typeof buildApp>>;
let dataDir: string;
let port: number;

beforeAll(async () => {
  core = createTestCore();
  app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore() });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("not listening");
  port = address.port;
  dataDir = mkdtempSync(join(tmpdir(), "aja-stdio-"));
});

afterAll(async () => {
  await app.close();
  core.cleanup();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("aja-mcp stdio proxy", () => {
  it("bridges a stdio MCP client to the running Hub", async () => {
    core.answers.save({ question: "Notice period?", answer: "2 weeks" }, { source: "web" });
    const client = new Client({ name: "stdio-test", version: "0.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("../bin/aja-mcp.js", import.meta.url))],
        env: { ...process.env, AJA_DATA_DIR: dataDir, AJA_PORT: String(port), AJA_TOKEN: TOKEN } as Record<
          string,
          string
        >,
        stderr: "pipe",
      }),
    );
    try {
      expect(client.getInstructions()).toContain("Never fabricate");
      const result = await client.callTool({ name: "answers_search", arguments: { question: "Notice period?" } });
      const [content] = result.content as { text: string }[];
      expect(JSON.parse(content?.text ?? "[]")[0]).toMatchObject({ answer: "2 weeks", match: "exact" });
    } finally {
      await client.close();
    }
  }, 20_000);
});
