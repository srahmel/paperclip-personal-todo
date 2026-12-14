import { AI_RESULT_KEY, readAiResult } from "./ai-work.js";
import type { Task } from "./model.js";

export type AiUpdate = {
  status: string;
  result: ReturnType<typeof readAiResult>;
  body: string | null;
};

async function getJson(path: string) {
  const response = await fetch(path, {
    credentials: "same-origin",
    signal: AbortSignal.timeout(15000),
  });
  return response.ok ? response.json() : null;
}

export async function* readAiUpdates(companyApi: string, tasks: Task[]) {
  for (let offset = 0; offset < tasks.length; offset += 50) {
    const chunk = tasks.slice(offset, offset + 50);
    const ids = chunk.map((task) => task.paperclipIssue!.id);
    const summaries = await getJson(
      `${companyApi}/issues/summaries?ids=${encodeURIComponent(ids.join(","))}`,
    );
    if (!Array.isArray(summaries)) continue;
    const updates = new Map<string, AiUpdate>();
    for (const task of chunk) {
      const issue = task.paperclipIssue!;
      const summary = summaries.find((row) => row.id === issue.id);
      if (!summary || typeof summary.status !== "string") continue;
      const mayHaveResult = ["done", "blocked", "cancelled"].includes(
        summary.status,
      );
      const doc = mayHaveResult
        ? await getJson(
            `/api/issues/${encodeURIComponent(issue.id)}/documents/${AI_RESULT_KEY}`,
          ).catch(() => null)
        : null;
      const body = typeof doc?.body === "string" ? doc.body : null;
      updates.set(task.doc_id, {
        status: summary.status,
        result: readAiResult(body),
        body,
      });
    }
    yield { chunk, updates };
  }
}
