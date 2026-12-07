#!/usr/bin/env node
// Runs the TypeScript entry point through tsx so the proxy works straight from the repo.
import { register } from "tsx/esm/api";

register();
await import("../src/main.ts");
