import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PORT, resolveDataDir } from "@aja/server/config";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/** In dev the UI runs on Vite; the proxy authenticates to the local Hub with its token so the browser never needs it. */
function hubToken(): string | undefined {
  if (process.env.AJA_TOKEN) return process.env.AJA_TOKEN;
  const path = join(resolveDataDir(), "hub-token");
  return existsSync(path) ? readFileSync(path, "utf8").trim() : undefined;
}

const hub = `http://127.0.0.1:${process.env.AJA_PORT ?? DEFAULT_PORT}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    proxy: {
      "/api": {
        target: hub,
        changeOrigin: true,
        // Read per request: on a first run the Hub creates the token after Vite has started.
        configure: (proxy) => {
          proxy.on("proxyReq", (req) => {
            const token = hubToken();
            if (token) req.setHeader("authorization", `Bearer ${token}`);
          });
        },
      },
    },
  },
  test: {
    environment: "jsdom",
  },
});
