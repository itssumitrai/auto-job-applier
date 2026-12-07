import type { Core, LlmConnection } from "@aja/core";
import {
  type ConnectionConfig,
  connectionConfigSchema,
  createLanguageModel,
  createLlmClient,
  type LlmClient,
  type SecretStore,
} from "@aja/llm";

/** Resolves stored connections (metadata in SQLite, key in the secret store) into usable LLM clients. */
export function createLlmRuntime(core: Core, secrets: SecretStore) {
  function configFor(connection: LlmConnection): ConnectionConfig {
    return connectionConfigSchema.parse({
      provider: connection.provider,
      model: connection.model,
      baseUrl: connection.baseUrl,
      apiKey: connection.secretRef ? secrets.get(connection.secretRef) : null,
    });
  }

  return {
    configFor,
    clientFor: (connection: LlmConnection): LlmClient => createLlmClient(createLanguageModel(configFor(connection))),

    /** The user's default connection, read fresh on every call; undefined when they chose "use my MCP client". */
    defaultClient(): { client: LlmClient; connection: LlmConnection } | undefined {
      const connection = core.llmConnections.getDefault();
      return connection
        ? { client: createLlmClient(createLanguageModel(configFor(connection))), connection }
        : undefined;
    },
  };
}

export type LlmRuntime = ReturnType<typeof createLlmRuntime>;
