import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";
import { IMPORT_PROMPT } from "./import-prompt.js";
import { fileURLToPath } from "node:url";
export const collectorInstructions =
  IMPORT_PROMPT +
  "\nFalls der CLI-Adapter die Plugin-Werkzeuge nicht direkt anbietet, verwende stattdessen den mitgelieferten HTTP-Helper: " +
  fileURLToPath(new URL("../scripts/import_tasks.py", import.meta.url)) +
  ". Führe ihn mit python aus. Zuerst list, dann upsert --payload <UTF-8-JSON-Datei> mit provider/tasks und abschließend report --payload <UTF-8-JSON-Datei> mit provider/status/message/coverageFrom/coverageTo/count. Der Helper verwendet ausschließlich die vorhandenen PAPERCLIP_API_URL, PAPERCLIP_COMPANY_ID, PAPERCLIP_API_KEY und PAPERCLIP_RUN_ID aus deinem Lauf. Schlüssel nie ausgeben oder in Dateien/Argumente kopieren. Kein neuer Zugang ist nötig. Er meldet technische Unerreichbarkeit ausdrücklich; einen fehlgeschlagenen Schreibzugriff nicht als gespeichert ausgeben." +
  "\nFühre nach den Quellenberichten einmal python mit demselben Helper und dem Befehl dispatch aus, auch wenn die Plugin-Werkzeuge für den Import verfügbar waren. Der Helper übergibt nur im Board freigegebene Aufgaben. Erwähne die Anzahl der Übergaben und etwaige Fehler im Abschlussbericht. Lege diese Paperclip-Aufgaben nicht selbst an.";
export const PLUGIN_ID = "srahmel.personal-todo";
export const tools = [
  {
    name: "list_tasks",
    displayName: "Read tasks before import",
    description:
      "Reads tasks and source status from the personal board authorized for this agent.",
    parametersSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "upsert_tasks",
    displayName: "Import tasks from Office or Fyxer",
    description:
      "Deduplicates evidenced tasks while preserving manual notes and edits.",
    parametersSchema: {
      type: "object",
      properties: {
        provider: { enum: ["outlook", "teams", "fyxer"] },
        tasks: {
          type: "array",
          maxItems: 100,
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              sourceKey: { type: "string" },
              taskKey: { type: "string" },
              existingId: { type: "string" },
              kind: { enum: ["mine", "delegated"] },
              owner: { type: "string" },
              due: { type: ["string", "null"] },
              prio: { enum: [1, 2, 3] },
              status: { enum: ["open", "doing", "waiting", "done"] },
              category: { enum: ["direct", "partial", "blocked"] },
              area: {
                enum: [
                  "security",
                  "infrastructure",
                  "software",
                  "data",
                  "finance",
                  "compliance",
                  "org",
                ],
              },
              hint: { type: "string" },
              help: { type: "string" },
              needs: { type: "string" },
              hr: { type: "boolean" },
              paperclipWork: { enum: ["draft", "research"] },
              paperclipTeam: { enum: ["finance", "sales", "customerService"] },
              completionEvidence: { type: "string" },
              source: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  date: { type: "string" },
                  url: { type: "string" },
                  at: { type: "string" },
                  externalId: { type: "string" },
                },
                required: ["title", "date"],
              },
            },
            required: ["title", "sourceKey", "taskKey", "source"],
          },
        },
      },
      required: ["provider", "tasks"],
      additionalProperties: false,
    },
  },
  {
    name: "report_source",
    displayName: "Report source checks",
    description:
      "Reports actual coverage and errors for each source; only complete successful checks advance the checkpoint.",
    parametersSchema: {
      type: "object",
      properties: {
        provider: { enum: ["outlook", "teams", "fyxer"] },
        status: { enum: ["ok", "partial", "error"] },
        message: { type: "string" },
        coverageFrom: { type: "string" },
        coverageTo: { type: "string" },
        count: { type: "integer", minimum: 0 },
      },
      required: ["provider", "status", "message"],
      additionalProperties: false,
    },
  },
] as const;
const manifest: PaperclipPluginManifestV1 = {
  id: PLUGIN_ID,
  apiVersion: 1,
  version: "0.1.6",
  displayName: "Personal Task Board",
  description:
    "Personal tasks from Outlook, Teams, and Fyxer with sources, due dates, and manual editing.",
  author: "srahmel",
  categories: ["ui", "automation"],
  capabilities: [
    "database.namespace.migrate",
    "database.namespace.read",
    "database.namespace.write",
    "api.routes.register",
    "ui.page.register",
    "ui.sidebar.register",
    "ui.action.register",
    "agent.tools.register",
    "agents.read",
    "routines.managed",
    "activity.log.write",
  ],
  entrypoints: { worker: "./dist/worker.js", ui: "./dist/ui" },
  database: { namespaceSlug: "personal_todo", migrationsDir: "migrations" },
  apiRoutes: [
    {
      routeKey: "snapshot",
      method: "GET",
      path: "/board",
      auth: "board-or-agent",
      capability: "api.routes.register",
      companyResolution: { from: "query", key: "companyId" },
    },
    {
      routeKey: "command",
      method: "POST",
      path: "/board",
      auth: "board-or-agent",
      capability: "api.routes.register",
      companyResolution: { from: "body", key: "companyId" },
    },
  ],
  tools: tools as unknown as PaperclipPluginManifestV1["tools"],
  routines: [
    {
      routineKey: "morning-brief",
      title: "Personal Task Board: Morning Brief (Office + Fyxer)",
      description: collectorInstructions,
      status: "paused",
      priority: "medium",
      concurrencyPolicy: "coalesce_if_active",
      catchUpPolicy: "skip_missed",
      triggers: [
        {
          kind: "schedule",
          label: "Weekday mornings",
          enabled: true,
          cronExpression: "0 9 * * 1-5",
          timezone: "Europe/Berlin",
          signingMode: null,
          replayWindowSec: null,
        },
      ],
    },
  ],
  ui: {
    slots: [
      {
        type: "page",
        id: "board",
        displayName: "My tasks",
        exportName: "BoardPage",
        routePath: "personal-todo",
      },
      {
        type: "sidebar",
        id: "board-link",
        displayName: "My tasks",
        exportName: "BoardSidebar",
      },
      {
        type: "appShellOverlay",
        id: "coordinator-board-link",
        displayName: "My tasks",
        exportName: "CoordinatorBoardLink",
      },
    ],
  },
};
export default manifest;
