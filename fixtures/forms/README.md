# Form fixtures

Application forms used by tests. Tests never load live job sites (AGENTS.md invariant 8).

| File                        | Source                                                                 | Notes                          |
| --------------------------- | ---------------------------------------------------------------------- | ------------------------------ |
| `greenhouse-basic.html`     | Hand-written, Greenhouse-style markup                                  | Used by the Playwright e2e     |
| `greenhouse-job-board.html` | Rendered DOM of a public `job-boards.greenhouse.io` posting            | Captured 2026-12-06            |
| `lever-apply.html`          | Rendered DOM of a public `jobs.lever.co/<company>/<id>/apply`          | Captured 2026-12-06 (demo co.) |
| `ashby-application.html`    | Rendered DOM of a public `jobs.ashbyhq.com/<company>/<id>/application` | Captured 2026-12-06            |

Captured fixtures are the DOM after the page's scripts ran, with `<script>`, `<style>`, `<svg>`, `<iframe>` and
`<meta>` removed, so they show the markup the extension sees but have no behaviour (React dropdowns won't open).
To add one: render the page in a browser, strip those elements, save it here, and add assertions to
`apps/extension/src/dom/ats-fixtures.test.ts`.
