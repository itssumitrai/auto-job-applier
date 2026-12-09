# Design

## Decision (2026-12-08): two skills instead of an app

v0.1 was a local Hub (REST + MCP + WebSocket), a web app, a custom MV3 extension, an LLM provider layer, a scanner
and seven packages. Using it meant running dev servers, pairing an extension, copying a token into the MCP client
and, for resume import without an API key, a multi-step MCP round trip.

What the user actually needs is: import a resume once, keep the facts somewhere editable, and have the assistant
fill applications in the browser and ask about anything it doesn't know. Claude Code already provides the LLM,
the terminal for questions, file access for storage, subagents for parallel work, and (with Claude in Chrome) a
browser that has the user's own sign-ins. So v0.2 is just instructions:

| v0.1                                | v0.2                                                      |
| ----------------------------------- | --------------------------------------------------------- |
| SQLite + Drizzle, change_log        | Markdown files in `~/.job-apply/`, backups in `history/` |
| LLM provider layer / API keys       | The Claude Code session itself                            |
| Web app (profile, inbox, settings)  | Conversation; files are hand-editable                     |
| Custom extension + WS bridge        | Claude in Chrome                                          |
| Queue / unattended inbox            | Batch apply with subagents; questions asked once          |
| Scanner (Greenhouse/Lever/Ashby)    | Dropped — the user brings links                           |

Kept from v0.1: the resume extraction rules, the form-option matching rules (yes/no, decline, countries), ATS
quirks (comboboxes, yes/no buttons, upload groups), and the invariants below.

Trade-offs accepted: Claude Code only (not LLM-agnostic); no automated tests of form filling; no job discovery.

## Invariants

1. **Never fabricate.** Values come from `~/.job-apply/` or from the user.
2. **Every submit needs the user's explicit yes for that job** in the conversation. Subagents never submit.
3. **No CAPTCHA, bot-check or login bypass.** Hand off to the user.
4. **Sensitive identifiers are never stored**; EEO answers are opt-in.
5. **Every profile/answer change is backed up** to `history/` before writing.

## Batch flow

```
main agent ── parse links, dedupe, check applications.md
   ├─ ask the usual questions missing from answers.md, once
   ├─ job-filler subagent per job on Sonnet (≤4 at once): open tab, fill known fields, return a short report
   │    (no questions, no writes, no consents)
   ├─ merge unknown questions across jobs → ask user once → save to answers.md
   ├─ SendMessage answers to each subagent → it finishes its tab
   └─ one review list → user picks which to submit → main agent submits and logs
```

Subagents only read the data files; the main agent is the only writer, so there are no concurrent writes.

**Models.** Form filling is most of the tokens, so it runs on Sonnet: the plugin ships `agents/job-filler.md`
(`model: sonnet`, browser and Read tools only), and the skill also passes `model: "sonnet"` on each Agent call. The
main session keeps the user's model for merging questions, consents and submits. Haiku isn't used: custom dropdowns,
multi-step portals and the never-fabricate rule need more judgement than it reliably gives, and a wrong answer on a
submitted application costs more than the tokens saved.
