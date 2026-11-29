https://learn-mcp-step-02.zeeshanabas.workers.dev/mcp

# Step 02 notes

## Good tool vs deliberately bad tool

`src/bad-tool.ts` holds a deliberately badly designed version of `get_note`. It is not registered in `src/index.ts`, so it never appears on the deployed server.

| | Bad: `get` | Good: `get_note` |
| --- | --- | --- |
| Name | `get` — could mean any data in any store | `get_note` — action and resource are explicit |
| Description | Missing; the model sees only the name | Says when to use it and when to use `list_notes` instead |
| Input schema | Optional `q` and `id`, no limits: empty, ambiguous or oversized calls all pass | Required `id`, 1-100 characters, with recovery messages |
| Result | One unstructured text string | Short text summary plus `structuredContent.note` |
| Errors | Throws `bad input`, which gives the model nothing to retry with | `isError: true`, text that says what to do next, and `nextStep: "list_notes"` |
| Annotations | None, so the client assumes a possibly destructive write | `readOnlyHint: true`, `destructiveHint: false` |

## Why the good version gets called correctly more often

- The model chooses tools from their names, descriptions and schemas. A description is a prompt: `get_note` tells the model "one note by exact ID, not for browsing", while `get` leaves that decision to chance.
- A tight schema makes the right call the only valid call. With the bad schema the model can pass `q`, pass `id`, pass both or pass nothing, and the handler still answers, so a wrong call never gets corrected.
- Structured output gives the model a stable `note.id` to carry into the next call; a free-text result has to be parsed by guesswork.
- A recoverable error lets the model self-correct on the next turn: "call `list_notes`, then retry with an exact ID" is actionable, while `bad input` is not.
- Annotations let a client auto-approve a read-only tool and prompt for destructive ones. They are hints rather than enforcement, but they reduce friction for the good tool and make the bad tool look risky by default.
