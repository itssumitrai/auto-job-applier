import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: ".",
  entrypointsDir: "entrypoints",
  manifest: {
    name: "Auto Job Applier",
    description: "Reads and fills job application forms for your AI client. Submitting always needs your click.",
    // activeTab is not enough: the Hub drives tabs while the user is elsewhere. Scripts are injected only on demand.
    permissions: ["tabs", "scripting", "storage", "alarms"],
    host_permissions: ["<all_urls>"],
    minimum_chrome_version: "120",
  },
});
