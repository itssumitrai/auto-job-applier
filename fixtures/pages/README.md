# Page fixtures

Synthetic pages that mirror the structure of job sites the extension reads (not forms). They contain no real data
and are hand-written rather than captured, because the real pages are the user's signed-in LinkedIn session.

| File                           | Mirrors                                                                  |
| ------------------------------ | ------------------------------------------------------------------------ |
| `linkedin-search.html`         | Search results: signed-in list (with an unrendered card) and guest cards |
| `linkedin-job-external.html`   | Signed-in job page whose Apply goes to the company site                  |
| `linkedin-job-easy-apply.html` | Job page with Easy Apply                                                 |
| `linkedin-job-guest.html`      | Signed-out job page with the offsite apply link                          |

When LinkedIn changes its markup, update these to the new structure and adjust `apps/extension/src/dom/job-pages.ts`.
Biome ignores them since they reproduce third-party markup as-is.
