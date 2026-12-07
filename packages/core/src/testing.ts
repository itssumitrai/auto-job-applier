import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Core, createCore } from "./core.ts";

/** In-memory core with a throwaway files directory, for tests in any package. */
export function createTestCore(): Core & { cleanup: () => void } {
  const filesDir = mkdtempSync(join(tmpdir(), "aja-test-"));
  const core = createCore({ dbPath: ":memory:", filesDir });
  return {
    ...core,
    cleanup: () => {
      core.close();
      rmSync(filesDir, { recursive: true, force: true });
    },
  };
}
