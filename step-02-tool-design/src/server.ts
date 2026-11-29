import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

type Note = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
};

const NOTE_KEY_PREFIX = "note:";

function noteKey(id: string): string {
  return `${NOTE_KEY_PREFIX}${id}`;
}

function asNotesEnv(value: unknown): Env {
  return value as Env;
}

async function getNote(id: string): Promise<Note | null> {
  const kv = asNotesEnv(env).NOTES;
  return kv.get<Note>(noteKey(id), "json");
}

async function putNote(note: Note): Promise<void> {
  const kv = asNotesEnv(env).NOTES;
  await kv.put(noteKey(note.id), JSON.stringify(note));
}

async function deleteNote(id: string): Promise<boolean> {
  const existing = await getNote(id);
  if (!existing) return false;
  const kv = asNotesEnv(env).NOTES;
  await kv.delete(noteKey(id));
  return true;
}

async function listNotes(): Promise<Note[]> {
  const kv = asNotesEnv(env).NOTES;
  const keys: string[] = [];
  let cursor: string | undefined;
  let listComplete = false;

  while (!listComplete) {
    const page = await kv.list({ prefix: NOTE_KEY_PREFIX, cursor });
    keys.push(...page.keys.map((key) => key.name));
    listComplete = page.list_complete;
    cursor = page.list_complete ? undefined : page.cursor;
  }

  const notes = await Promise.all(
    keys.map(async (key) => kv.get<Note>(key, "json")),
  );

  return notes.filter((note): note is Note => note !== null);
}

function textResult(text: string, structuredContent: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent,
  };
}

function errorResult(text: string, structuredContent: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent,
    isError: true,
  };
}

export function createServer(): McpServer {
  const server = new McpServer({
    name: "stockroom-notes",
    version: "1.0.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description:
        "List account notes stored in the shared notes store. Use this when the user wants to browse, search by title, or see recent notes. Do not use this to fetch one known note by ID; use get_note instead.",
      inputSchema: {
        query: z
          .string({ error: "Query must be text. Omit query to list all notes." })
          .trim()
          .min(1, {
            error: "Query cannot be empty. Omit query to list all notes, or give a title fragment.",
          })
          .max(120, {
            error: "Query is too long (maximum 120 characters). Try a shorter title fragment.",
          })
          .optional()
          .describe("Optional case-insensitive text to match in note titles."),
        limit: z
          .number({ error: "Limit must be a number between 1 and 50." })
          .int({ error: "Limit must be a whole number between 1 and 50." })
          .min(1, { error: "Limit must be at least 1. Omit limit to use the default of 10." })
          .max(50, { error: "Limit cannot exceed 50. Ask for fewer notes." })
          .default(10)
          .describe("Maximum number of notes to return. Defaults to 10, capped at 50."),
        sortBy: z
          .enum(["createdAt", "updatedAt", "title"], {
            error: "sortBy must be one of createdAt, updatedAt or title.",
          })
          .default("updatedAt")
          .describe("Field used to sort notes. Defaults to updatedAt."),
        order: z
          .enum(["asc", "desc"], { error: "order must be asc or desc." })
          .default("desc")
          .describe("Sort direction. Defaults to desc so newest or latest-updated notes appear first."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ query, limit, sortBy, order }) => {
      const normalizedQuery = query?.toLowerCase();
      const notes = (await listNotes())
        .filter((note) =>
          normalizedQuery ? note.title.toLowerCase().includes(normalizedQuery) : true,
        )
        .sort((a, b) => {
          const left = a[sortBy];
          const right = b[sortBy];
          const comparison = left.localeCompare(right);
          return order === "asc" ? comparison : -comparison;
        })
        .slice(0, limit);

      const summary =
        notes.length === 0
          ? normalizedQuery
            ? `No notes matched "${query}". Try a shorter query or call list_notes without query.`
            : "No notes found. Use create_note to add the first account note."
          : `Found ${notes.length} note${notes.length === 1 ? "" : "s"}.`;

      return textResult(summary, { notes, count: notes.length, query: query ?? null, sortBy, order });
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description:
        "Fetch one account note by its exact note ID. Use this when you already know the note ID from list_notes or a previous result. Do not use this to browse notes; use list_notes instead.",
      inputSchema: {
        id: z
          .string({ error: "Provide a note ID as text. Call list_notes to find valid IDs." })
          .trim()
          .min(1, { error: "Provide a note ID. Call list_notes to find valid IDs." })
          .max(100, {
            error: "That note ID is too long (maximum 100 characters). Copy an exact ID from list_notes.",
          })
          .describe("Exact note ID, for example a UUID returned by list_notes or create_note."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await getNote(id);
      if (!note) {
        return errorResult(
          `Note "${id}" was not found. Use list_notes to find valid note IDs, then call get_note with an exact ID.`,
          { error: "note_not_found", id, nextStep: "list_notes" },
        );
      }

      return textResult(`Note "${note.title}" (${note.id}).`, { note });
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description:
        "Create a new account note for a sales rep interaction. Use this when the user wants to save a new note. Do not use this to update or delete an existing note; this step only supports create, read, list, and delete.",
      inputSchema: {
        title: z
          .string({ error: "Provide a title as text (1-120 characters)." })
          .trim()
          .min(1, { error: "Provide a title (1-120 characters), such as the customer or call subject." })
          .max(120, { error: "Title is too long (maximum 120 characters). Shorten it." })
          .describe("Short note title, such as the customer or call subject."),
        body: z
          .string({ error: "Provide note details as text (1-5000 characters)." })
          .trim()
          .min(1, { error: "Provide the note details (1-5000 characters), such as what was discussed." })
          .max(5000, { error: "Note body is too long (maximum 5000 characters). Shorten it." })
          .describe("The note details, such as what was discussed and any follow-up."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, body }) => {
      const now = new Date().toISOString();
      const note: Note = {
        id: crypto.randomUUID(),
        title,
        body,
        createdAt: now,
        updatedAt: now,
      };
      await putNote(note);

      return textResult(`Created note "${note.title}" (${note.id}).`, { note });
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description:
        "Permanently delete an account note by its exact note ID. Use this only when the user clearly asks to remove a specific note. If you do not know the ID, call list_notes first. This action cannot be undone.",
      inputSchema: {
        id: z
          .string({ error: "Provide a note ID as text. Call list_notes to find valid IDs." })
          .trim()
          .min(1, { error: "Provide a note ID. Call list_notes to find valid IDs." })
          .max(100, {
            error: "That note ID is too long (maximum 100 characters). Copy an exact ID from list_notes.",
          })
          .describe("Exact note ID of the note to delete."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const existing = await getNote(id);
      if (!existing) {
        return errorResult(
          `Cannot delete note "${id}" because it was not found. Use list_notes to find valid note IDs before deleting.`,
          { error: "note_not_found", id, nextStep: "list_notes" },
        );
      }

      await deleteNote(id);
      return textResult(`Deleted note "${existing.title}" (${existing.id}).`, {
        deleted: true,
        note: existing,
      });
    },
  );

  return server;
}
