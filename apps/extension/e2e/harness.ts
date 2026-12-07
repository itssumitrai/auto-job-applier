import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { resolve } from "node:path";
import { createTestCore } from "@aja/core/testing";
import { MemorySecretStore } from "@aja/llm";
import { buildApp, ExtensionBridge } from "@aja/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type BrowserContext, chromium } from "@playwright/test";

const EXTENSION = resolve(import.meta.dirname, "../.output/chrome-mv3");
const FIXTURES = resolve(import.meta.dirname, "../../../fixtures/forms");
const TOKEN = "e2e-hub-token";

const portOf = (server: { address(): ReturnType<Server["address"]> }) => {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("not listening");
  return address.port;
};

/** Serves fixtures/forms over HTTP; tests never touch live job sites. */
async function serveFixtures(): Promise<{ url: (name: string) => string; close: () => Promise<void> }> {
  const server = createServer(async (req, res) => {
    try {
      const name = (req.url ?? "/").replace(/^\//, "").replace(/\?.*$/, "");
      if (!/^[\w-]+\.html$/.test(name)) throw new Error("bad name");
      res.writeHead(200, { "content-type": "text/html" }).end(await readFile(resolve(FIXTURES, name)));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = portOf(server);
  return {
    url: (name) => `http://127.0.0.1:${port}/${name}`,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

export interface Harness {
  core: ReturnType<typeof createTestCore>;
  bridge: ExtensionBridge;
  context: BrowserContext;
  mcp: Client;
  fixtureUrl: (name: string) => string;
  /** Calls an MCP tool and parses its JSON result. */
  call: <T = Record<string, unknown>>(name: string, args?: Record<string, unknown>) => Promise<T>;
  close: () => Promise<void>;
}

/** A real Hub (in-memory data), Chromium with the built extension, paired through the popup, and an MCP client. */
export async function startHarness(): Promise<Harness> {
  const core = createTestCore();
  const bridge = new ExtensionBridge();
  const app = await buildApp({ core, token: TOKEN, secrets: new MemorySecretStore(), bridge });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const hubPort = portOf(app.server);
  const fixtures = await serveFixtures();

  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const extensionId = new URL(worker.url()).host;

  // Pair the way a user does: code from the Hub, typed into the popup.
  const { code } = (
    await app.inject({
      method: "POST",
      url: "/api/extension/pairing-code",
      headers: { authorization: `Bearer ${TOKEN}` },
    })
  ).json() as { code: string };
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.locator("summary").click();
  await popup.locator("#hub").fill(`ws://127.0.0.1:${hubPort}`);
  await popup.locator("#code").fill(code);
  await popup.getByRole("button", { name: "Pair" }).click();
  await popup.getByText("Connected to the app.").waitFor();
  await popup.close();

  const mcp = new Client({ name: "e2e", version: "0.0.0" });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${hubPort}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
    }),
  );

  const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const result = await mcp.callTool({ name, arguments: args });
    const [content] = result.content as { type: string; text: string }[];
    if (result.isError) throw new Error(content?.text);
    return JSON.parse(content?.text ?? "null") as T;
  };

  return {
    core,
    bridge,
    context,
    mcp,
    fixtureUrl: fixtures.url,
    call,
    close: async () => {
      await mcp.close();
      await context.close();
      await fixtures.close();
      await app.close();
      core.cleanup();
    },
  };
}
