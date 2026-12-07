import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import type { McpContext } from "../mcp/context.ts";
import { createMcpServer } from "../mcp/server.ts";

/**
 * MCP over Streamable HTTP, stateless: every request gets its own server and transport, so any number of clients
 * can connect and the Hub can restart without breaking sessions. Auth (Bearer token) is enforced by the auth hook.
 */
export function registerMcpRoutes(app: FastifyInstance, ctx: McpContext): void {
  app.route({
    method: ["GET", "POST", "DELETE"],
    url: "/mcp",
    handler: async (request, reply) => {
      if (request.method !== "POST") {
        // Stateless mode has no server-initiated stream or session to delete.
        return reply.code(405).header("allow", "POST").send({ error: "method_not_allowed" });
      }
      const server = createMcpServer(ctx);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      reply.hijack();
      reply.raw.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
    },
  });
}
