// Isolated visual test host. Synthetic data only; never connects to Paperclip or Office.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createIssueSchema } from "@paperclipai/shared";
import type {
  PluginContext,
  PluginApiRequestInput,
} from "@paperclipai/plugin-sdk";
import { createService } from "../src/service.js";
import { localDay, type PaperclipIssue } from "../src/model.js";
import { resolveLocale } from "../src/i18n.js";
import { AI_RESULT_KEY, AI_WORK_INSTRUCTION } from "../src/ai-work.js";
const ns = "plugin_personal_todo_f8dc7ec3ac",
  db = new PGlite();
await db.exec("CREATE SCHEMA " + ns);
for (const migration of ["001_tasks.sql", "002_automatic_handoff.sql"])
  await db.exec(
    await readFile(
      new URL(`../migrations/${migration}`, import.meta.url),
      "utf8",
    ),
  );
const clients = new Set<import("node:http").ServerResponse>();
const previewAgents = [
  {
    id: "24327172-f799-4a3d-b603-523d4a289b27",
    name: "Example Chief",
    role: "ceo",
    reportsTo: null,
    status: "idle",
  },
  {
    id: "b5725746-7bfb-4a6e-a9fb-67f18d3625fd",
    name: "Example Specialist",
    role: "qa",
    reportsTo: "24327172-f799-4a3d-b603-523d4a289b27",
    status: "idle",
  },
];
const previewUsers = [
  {
    principalId: "preview-colleague",
    status: "active",
    user: { name: "Example Colleague" },
  },
];
const previewIssues = new Map<
  string,
  PaperclipIssue & {
    assigneeAgentId?: string | null;
    assigneeUserId?: string | null;
    title: string;
    status: string;
    visibility: string;
    description?: string | null;
  }
>();
const ctx = {
  db: {
    namespace: ns,
    query: async (s: string, p?: unknown[]) => (await db.query(s, p)).rows,
    execute: async (s: string, p?: unknown[]) => ({
      rowCount: (await db.query(s, p)).affectedRows ?? 0,
    }),
  },
  streams: {
    open() {},
    emit(_channel: string, data: unknown) {
      for (const c of clients)
        c.write("data: " + JSON.stringify(data) + "\n\n");
    },
  },
  activity: { async log() {} },
  agents: {
    async list() {
      return previewAgents;
    },
    async get(id: string) {
      return { id, status: "idle" };
    },
  },
  routines: {
    managed: {
      async get() {
        return { routine: { id: "preview-routine", status: "paused" } };
      },
      async reconcile() {
        return { routineId: "preview-routine" };
      },
      async update() {
        return {};
      },
      async run() {
        return { id: "preview-run" };
      },
    },
  },
} as unknown as PluginContext;
const service = createService(ctx),
  scope = { companyId: "preview", userId: "preview-user" },
  today = localDay();
const rows = [
  {
    title: "Prüfe den Budgetentwurf für das kommende Quartal",
    area: "finance",
    prio: 1,
    category: "partial",
    due: "2020-01-01",
    hint: "Die aktualisierten Zahlen liegen zur Entscheidung vor.",
  },
  {
    title: "Bestätige den Termin für die Infrastruktur-Abstimmung",
    area: "infrastructure",
    prio: 2,
    category: "direct",
    due: today,
  },
  {
    title: "Kläre die Zuständigkeit für den Sicherheitsbericht",
    area: "security",
    prio: 1,
    category: "blocked",
    status: "waiting",
    due: null,
  },
  {
    title: "Ergänze die Datenschutzprüfung für das neue Portal",
    area: "compliance",
    prio: 2,
    category: "partial",
    due: null,
    hr: true,
  },
  {
    title: "Prüfe das Datenmodell der Serviceberichte",
    area: "data",
    prio: 2,
    category: "direct",
    due: null,
    status: "doing",
  },
  {
    title: "Fasse das Testprotokoll zusammen",
    area: "software",
    prio: 2,
    category: "direct",
    due: null,
  },
  {
    title: "Bereite den Versand der Beispielantwort vor",
    area: "org",
    prio: 2,
    category: "direct",
    due: null,
  },
  {
    title:
      "Bereite die nächste Software-Abnahme mit einem bewusst längeren Titel für die mobile Ansicht vor",
    area: "software",
    prio: 3,
    category: "partial",
    due: null,
  },
  {
    title: "Bestätige die Übergabe im Team",
    area: "org",
    prio: 2,
    category: "direct",
    due: null,
    status: "done",
    completionEvidence: "Im Test bestätigt",
  },
  {
    title: "Liefere die aktualisierte Ressourcenplanung",
    area: "org",
    prio: 1,
    kind: "delegated",
    owner: "Alex Beispiel",
    due: "2020-01-01",
    status: "waiting",
  },
  {
    title: "Stelle die technischen Unterlagen bereit",
    area: "software",
    prio: 2,
    kind: "delegated",
    owner: "Kim Beispiel",
    due: null,
  },
];
await service.ingest(scope, {
  provider: "fyxer",
  tasks: rows.map((r, i) => ({
    ...r,
    taskKey: "demo-" + i,
    sourceKey: "demo-" + i,
    source: {
      title: "Beispielbesprechung · Testdaten",
      date: today,
      url: "https://example.com/meeting",
      at: "12:30",
    },
    help: "Ich kann die vorhandenen Informationen strukturieren und eine Entscheidungsvorlage vorbereiten.",
    needs: "Deine Entscheidung zum nächsten Schritt.",
  })),
});
for (const provider of ["outlook", "teams", "fyxer"])
  await service.report(scope, {
    provider,
    status: provider === "teams" ? "partial" : "ok",
    coverageFrom: "2020-01-01T00:00:00Z",
    coverageTo: new Date().toISOString(),
    message:
      provider === "teams"
        ? "Testfall: Ein Thread ist noch nicht geprüft."
        : "Synthetische Testdaten, keine echten Nachrichten.",
    count: provider === "fyxer" ? 9 : 0,
  });
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url!, "http://127.0.0.1");
    if (url.pathname === "/api/companies/preview/user-directory") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ users: previewUsers }));
      return;
    }
    if (url.pathname === "/api/companies/preview/issues/summaries") {
      const ids = new Set(url.searchParams.get("ids")?.split(","));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify(
          [...previewIssues.values()]
            .filter((issue) => ids.has(issue.id))
            .map(({ id, status }) => ({ id, status })),
        ),
      );
      return;
    }
    const documentMatch = url.pathname.match(
      /^\/api\/issues\/([^/]+)\/documents\/([^/]+)$/,
    );
    if (documentMatch?.[2] === AI_RESULT_KEY) {
      const issue = [...previewIssues.values()].find(
        (item) => item.id === documentMatch[1],
      );
      const body =
        issue?.status === "done"
          ? "## Completed task\n\nDas synthetische Testprotokoll ist ausgewertet.\n\n## Evidence\n\nPreview test protocol"
          : issue?.status === "blocked"
            ? "## Next action\n\nDie Beispielantwort steht bereit. Der Versand erfordert Freigabe."
            : null;
      res.writeHead(body ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ body }));
      return;
    }
    if (url.pathname.startsWith("/preview/issues/")) {
      const id = url.pathname.split("/").at(-1);
      const issue = [...previewIssues.values()].find(
        (issue) => issue.id === id,
      );
      res.writeHead(issue ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(issue ?? { error: "Unknown preview task" }));
      return;
    }
    if (url.pathname.includes("/bridge/stream/")) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.write(":ok\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (
      url.pathname.endsWith("/api/board") ||
      url.pathname === "/api/companies/preview/issues"
    ) {
      let body = "";
      for await (const chunk of req) {
        body += String(chunk);
        if (body.length > 1000000) throw new Error("Too large");
      }
      const payload = body ? JSON.parse(body) : {};
      if (
        url.pathname === "/api/companies/preview/issues" &&
        req.method === "POST"
      ) {
        const issue = createIssueSchema.parse(payload);
        if (
          !issue.title ||
          issue.visibility !== "private" ||
          !issue.idempotencyKey ||
          (issue.assigneeAgentId &&
            !previewAgents.some(
              (agent) => agent.id === issue.assigneeAgentId,
            )) ||
          (issue.assigneeUserId &&
            ![
              scope.userId,
              ...previewUsers.map((user) => user.principalId),
            ].includes(issue.assigneeUserId))
        )
          throw new Error(
            "Expected a private draft with a valid assignee and an idempotency key",
          );
        const existing = previewIssues.get(issue.idempotencyKey);
        const ai =
          issue.status === "todo" &&
          issue.description?.startsWith(AI_WORK_INSTRUCTION);
        const result = existing ?? {
          id: randomUUID(),
          identifier: `PREVIEW-${previewIssues.size + 1}`,
          title: issue.title,
          status: ai
            ? issue.title.includes("Versand")
              ? "blocked"
              : "done"
            : issue.status,
          visibility: issue.visibility,
          description: issue.description,
          assigneeAgentId: issue.assigneeAgentId,
          assigneeUserId: issue.assigneeUserId,
        };
        previewIssues.set(issue.idempotencyKey, result);
        res.writeHead(existing ? 200 : 201, {
          "Content-Type": "application/json",
        });
        res.end(
          JSON.stringify(
            existing
              ? {
                  ...result,
                  deduplicated: true,
                  deduplicationReason: "idempotency_key",
                }
              : result,
          ),
        );
        return;
      }
      const value = await service.api({
        routeKey: req.method === "GET" ? "snapshot" : "command",
        companyId: "preview",
        actor: {
          actorType: "user",
          actorId: "preview-user",
          userId: "preview-user",
        },
        body: payload,
        query: {},
      } as PluginApiRequestInput);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
      return;
    }
    let html = await readFile(
      new URL(
        process.argv.includes("--preview-build")
          ? "../dist/preview/ui/board.html"
          : "../dist/ui/board.html",
        import.meta.url,
      ),
      "utf8",
    );
    const locale = resolveLocale(url.searchParams.get("lang"));
    html = html
      .replace('<html lang="en">', '<html lang="' + locale + '">')
      .replace(
        '<div id="app"></div>',
        '<div id="app" data-issues-path="%2Fpreview%2Fissues"></div>',
      );
    if (url.searchParams.get("controls") === "1") {
      // Preview-only controls exercise live language changes without production settings.
      html = html
        .replace(
          "<body>",
          `<body><aside style="padding:8px 12px;border-bottom:1px solid var(--line)"><label>Preview language<select id="preview-language"><option value="en"${locale.startsWith("en") ? " selected" : ""}>English</option><option value="de"${locale.startsWith("de") ? " selected" : ""}>Deutsch</option></select></label></aside>`,
        )
        .replace(
          "</body>",
          '<script>document.querySelector("#preview-language").onchange=(e)=>{document.documentElement.lang=e.target.value;};</script></body>',
        );
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  } catch (e) {
    res.writeHead((e as { status?: number }).status ?? 500, {
      "Content-Type": "application/json",
    });
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
});
const port = Number(process.env.PERSONAL_TODO_PREVIEW_PORT ?? 3318);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Invalid PERSONAL_TODO_PREVIEW_PORT");
server.listen(port, "127.0.0.1", () =>
  console.log(`Isolated preview: http://127.0.0.1:${port}/?companyId=preview`),
);
async function stop() {
  for (const c of clients) c.end();
  server.close();
  await db.close();
  process.exit();
}
process.on("SIGINT", () => {
  void stop();
});
process.on("SIGTERM", () => {
  void stop();
});
