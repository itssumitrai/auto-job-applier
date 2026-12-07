export interface ConfirmSummary {
  title: string;
  company: string | null;
  fields: { label: string; value: string }[];
}

export type ConfirmDecision = { decision: "confirm" } | { decision: "reject"; note: string | null };

const STYLE = `
  :host { all: initial; }
  .bar { position: fixed; inset: auto 16px 16px 16px; z-index: 2147483647; max-height: 60vh; overflow: auto;
    font: 14px/1.4 system-ui, sans-serif; color: #18181b; background: #fff; border: 2px solid #4f46e5;
    border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,.25); padding: 16px; }
  h2 { margin: 0 0 4px; font-size: 16px; }
  p { margin: 0 0 12px; color: #52525b; }
  dl { display: grid; grid-template-columns: minmax(120px, 30%) 1fr; gap: 4px 12px; margin: 0 0 12px; }
  dt { color: #71717a; } dd { margin: 0; white-space: pre-wrap; word-break: break-word; }
  textarea { width: 100%; box-sizing: border-box; min-height: 48px; margin-bottom: 8px; font: inherit; }
  .actions { display: flex; gap: 8px; }
  button { font: inherit; padding: 8px 14px; border-radius: 8px; border: 1px solid #d4d4d8; background: #fff; cursor: pointer; }
  button.primary { background: #4f46e5; color: #fff; border-color: #4f46e5; font-weight: 600; }
  @media (prefers-color-scheme: dark) {
    .bar { color: #f4f4f5; background: #16161a; } p, dt { color: #a1a1aa; }
    button { background: #16161a; color: #f4f4f5; border-color: #3f3f46; }
  }
`;

/**
 * Shows the final-review bar inside the page (isolated in a shadow root) and resolves with the user's decision.
 * This is the only path to submitting an application, and only a real click on "Submit application" confirms.
 */
export function showConfirmBar(doc: Document, summary: ConfirmSummary, dryRun: boolean): Promise<ConfirmDecision> {
  doc.getElementById("aja-confirm-host")?.remove();
  const host = doc.createElement("div");
  host.id = "aja-confirm-host";
  const root = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const bar = doc.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "dialog");
  bar.setAttribute("aria-label", "Review application before submitting");

  const h2 = doc.createElement("h2");
  h2.textContent = `Submit application: ${summary.title}${summary.company ? ` at ${summary.company}` : ""}?`;
  const p = doc.createElement("p");
  p.textContent = dryRun
    ? "Dry run is on: confirming will NOT submit. Review the answers below."
    : "Auto Job Applier filled this form. Check the answers, then submit — or tell it what to fix.";
  const dl = doc.createElement("dl");
  for (const f of summary.fields) {
    const dt = doc.createElement("dt");
    dt.textContent = f.label;
    const dd = doc.createElement("dd");
    dd.textContent = f.value;
    dl.append(dt, dd);
  }
  const note = doc.createElement("textarea");
  note.placeholder = "What should be changed? (optional)";
  const actions = doc.createElement("div");
  actions.className = "actions";
  const submit = doc.createElement("button");
  submit.className = "primary";
  submit.textContent = dryRun ? "Looks good (dry run)" : "Submit application";
  const reject = doc.createElement("button");
  reject.textContent = "Not yet";
  actions.append(submit, reject);
  bar.append(h2, p, dl, note, actions);
  root.append(style, bar);
  doc.documentElement.append(host);
  // Focus the safe choice so a stray Enter never submits.
  reject.focus();

  return new Promise((resolve) => {
    submit.addEventListener("click", (event) => {
      // Synthetic clicks from page scripts or automation are ignored: only a real user can submit.
      if (!event.isTrusted) return;
      host.remove();
      resolve({ decision: "confirm" });
    });
    reject.addEventListener("click", () => {
      host.remove();
      resolve({ decision: "reject", note: note.value.trim() || null });
    });
  });
}

export function removeConfirmBar(doc: Document): void {
  doc.getElementById("aja-confirm-host")?.remove();
}
