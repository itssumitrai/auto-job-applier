import { formSnapshotSchema } from "@aja/form-engine";
import { type Method, type MethodResult, methods, type RequestMessage } from "@aja/protocol";
import { browser } from "wxt/browser";
import type { FrameCommand } from "./dom/handler.ts";
import type { ApplyTarget } from "./dom/job-pages.ts";

const CONTENT_SCRIPT = "/content-scripts/content.js";

async function waitForLoad(tabId: number, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await browser.tabs.get(tabId);
    if (tab.status === "complete") return;
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Injects the content script (idempotent) into every frame of the tab. */
async function inject(tabId: number): Promise<void> {
  await waitForLoad(tabId);
  await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: [CONTENT_SCRIPT] });
}

/** Runs a command in the given frames and returns each frame's result. */
async function inFrames(tabId: number, command: FrameCommand, frameIds?: number[]) {
  await inject(tabId);
  const results = await browser.scripting.executeScript({
    target: frameIds ? { tabId, frameIds } : { tabId, allFrames: true },
    func: (cmd: FrameCommand) =>
      (globalThis as unknown as { __aja: { handle: (c: FrameCommand) => Promise<unknown> } }).__aja.handle(cmd),
    args: [command],
  });
  return results.map((r) => ({ frameId: r.frameId ?? 0, result: r.result }));
}

async function inFrame(tabId: number, frameId: number, command: FrameCommand): Promise<unknown> {
  const [first] = await inFrames(tabId, command, [frameId]);
  return first?.result;
}

/** Tabs opened for applications; others are only touched when the AI names them explicitly. */
const controlled = new Set<number>();
browser.tabs.onRemoved.addListener((tabId) => controlled.delete(tabId));

const isLinkedIn = (url: string | undefined) =>
  !url || url === "about:blank" || /^https?:\/\/([^/]*\.)?linkedin\.com\//.test(url);

/**
 * Clicks an external Apply button and reports where it leads: the tab it opens (closed again afterwards) or, if it
 * navigates in place, the new location. Gives up after 15 s.
 */
async function followApplyClick(tabId: number): Promise<MethodResult<"apply_target">> {
  let opened: number | null = null;
  const onCreated = (tab: { id?: number; openerTabId?: number }) => {
    if (tab.openerTabId === tabId && tab.id !== undefined) opened = tab.id;
  };
  browser.tabs.onCreated.addListener(onCreated);
  try {
    if (!(await inFrame(tabId, 0, { op: "apply_click" }))) return { kind: "none", url: null };
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
      const watched = opened ?? tabId;
      const tab = await browser.tabs.get(watched).catch(() => null);
      const url = tab?.pendingUrl ?? tab?.url;
      if (tab && !isLinkedIn(url)) {
        if (opened !== null) await browser.tabs.remove(opened).catch(() => undefined);
        return { kind: "external", url: url ?? null };
      }
    }
    if (opened !== null) await browser.tabs.remove(opened).catch(() => undefined);
    return { kind: "none", url: null };
  } finally {
    browser.tabs.onCreated.removeListener(onCreated);
  }
}

type Handler<M extends Method> = (
  params: ReturnType<(typeof methods)[M]["params"]["parse"]>,
) => Promise<MethodResult<M>>;

const handlers: { [M in Method]: Handler<M> } = {
  list_tabs: async () =>
    (await browser.tabs.query({})).flatMap((t) =>
      t.id === undefined
        ? []
        : [{ tabId: t.id, url: t.url ?? "", title: t.title ?? "", controlled: controlled.has(t.id) }],
    ),

  open_tab: async ({ url, active }) => {
    const tab = await browser.tabs.create({ url, active });
    if (tab.id === undefined) throw new Error("Chrome did not open the tab");
    controlled.add(tab.id);
    await waitForLoad(tab.id);
    return { tabId: tab.id };
  },

  close_tab: async ({ tabId }) => {
    await browser.tabs.remove(tabId);
    return { ok: true as const };
  },

  page_text: async ({ tabId }) => {
    const [top] = await inFrames(tabId, { op: "text" }, [0]);
    return top?.result as MethodResult<"page_text">;
  },

  /** Merges every frame's snapshot; Workday and embedded Greenhouse boards put the form in an iframe. */
  snapshot: async ({ tabId }) => {
    const frames = await inFrames(tabId, { op: "snapshot" });
    const top = frames.find((f) => f.frameId === 0)?.result as MethodResult<"snapshot"> | undefined;
    const merged = formSnapshotSchema.parse({
      ...(top ?? { url: "", title: "", fields: [] }),
      fields: [],
      buttons: [],
      blockers: [],
      errors: [],
    });
    for (const { frameId, result } of frames) {
      const snap = result as MethodResult<"snapshot"> | null;
      if (!snap) continue;
      merged.fields.push(...snap.fields.map((f) => ({ ...f, frameId })));
      merged.buttons.push(...snap.buttons.map((b) => ({ ...b, id: frameId === 0 ? b.id : `${frameId}:${b.id}` })));
      merged.blockers.push(...snap.blockers);
      merged.errors.push(...snap.errors);
      merged.ats ??= snap.ats;
      merged.step ??= snap.step;
    }
    return merged;
  },

  fill: async ({ tabId, fills }) => {
    const byFrame = Map.groupBy(fills, (f) => f.frameId);
    const results: MethodResult<"fill"> = [];
    for (const [frameId, group] of byFrame) {
      results.push(...((await inFrame(tabId, frameId, { op: "fill", fills: group })) as MethodResult<"fill">));
    }
    return results;
  },

  upload: async ({ tabId, fieldId, frameId, file }) =>
    (await inFrame(tabId, frameId, { op: "upload", fieldId, file })) as MethodResult<"upload">,

  click: async ({ tabId, elementId }) => {
    const [frame, id] = elementId.includes(":") ? elementId.split(":") : ["0", elementId];
    return (await inFrame(tabId, Number(frame), { op: "click", elementId: id ?? elementId })) as MethodResult<"click">;
  },

  screenshot: async ({ tabId }) => {
    const tab = await browser.tabs.update(tabId, { active: true });
    if (!tab?.windowId) throw new Error("Tab has no window");
    await browser.windows.update(tab.windowId, { focused: true });
    return { dataUrl: await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" }) };
  },

  job_cards: async ({ tabId }) => (await inFrame(tabId, 0, { op: "job_cards" })) as MethodResult<"job_cards">,

  apply_target: async ({ tabId }) => {
    const target = (await inFrame(tabId, 0, { op: "apply_target" })) as ApplyTarget;
    if (target.kind !== "external_click") return target;
    return followApplyClick(tabId);
  },

  confirm_submit: async ({ tabId, submitButtonId, dryRun, summary, timeoutMs }) => {
    await browser.tabs.update(tabId, { active: true });
    const [frame, id] = submitButtonId?.includes(":") ? submitButtonId.split(":") : ["0", submitButtonId];
    const decision = inFrame(tabId, Number(frame), { op: "confirm", summary, submitButtonId: id ?? null, dryRun });
    const timeout = new Promise<MethodResult<"confirm_submit">>((resolve) =>
      setTimeout(() => resolve({ decision: "timeout", note: null }), timeoutMs),
    );
    return Promise.race([decision as Promise<MethodResult<"confirm_submit">>, timeout]);
  },
};

export async function runCommand(request: RequestMessage): Promise<unknown> {
  const method = request.method;
  const params = methods[method].params.parse(request.params);
  return (handlers[method] as (p: unknown) => Promise<unknown>)(params);
}
