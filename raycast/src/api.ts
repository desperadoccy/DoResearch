import { getPreferenceValues } from "@raycast/api";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** DoResearch's bundle identifier, used to bring the app to the front. */
export const APP_BUNDLE_ID = "com.kr8u7k.DoResearch";

const DEFAULT_CONNECTION_FILE = join(homedir(), "Library", "Application Support", "DoResearch", "api.json");
const REQUEST_TIMEOUT_MS = 8000;

/** The compact item record that `list_items` returns (see docs/API.md, "Item"). */
export type ItemSummary = {
  id: string;
  title: string;
  kind: "coding" | "experiment" | "writing" | "reading" | "task" | "personal" | "misc";
  status: "inbox" | "todo" | "in_progress" | "waiting" | "blocked" | "done" | "dropped";
  status_label: string;
  priority: "none" | "low" | "medium" | "high";
  project: { id: string; name: string; type: string } | null;
  due_date: string | null;
  today: boolean;
  checklist_done: number;
  checklist_total: number;
  tracks_progress: boolean;
  progress_current: number;
  progress_target: number | null;
  progress_label: string | null;
  revision: number;
};

/** Why the widget couldn't reach DoResearch; each reason gets its own empty state and fix. */
export type ConnectionProblem = "api-off" | "app-closed" | "unauthorized" | "other";

export class DoResearchError extends Error {
  constructor(
    readonly problem: ConnectionProblem,
    message: string,
  ) {
    super(message);
  }
}

type Connection = { baseURL: string; token: string };

function expandHome(path: string): string {
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

/** Reads the connection file the app writes when its local API is on, so the token is never stored here. */
async function connection(): Promise<Connection> {
  const { connectionFile } = getPreferenceValues<Preferences>();
  const path = connectionFile?.trim() ? expandHome(connectionFile.trim()) : DEFAULT_CONNECTION_FILE;
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    throw new DoResearchError("api-off", `No connection file at ${path}`);
  }
  const json = JSON.parse(raw) as { base_url?: string; token?: string };
  if (!json.base_url || !json.token) throw new DoResearchError("api-off", `${path} has no base_url or token`);
  return { baseURL: json.base_url.replace(/\/$/, ""), token: json.token };
}

async function callTool<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { baseURL, token } = await connection();
  let response: Response;
  try {
    response = await fetch(`${baseURL}/tools/${name}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    // Connection refused: the app is closed, or the API was switched off after the file was written.
    throw new DoResearchError("app-closed", "DoResearch isn't answering");
  }
  const json = (await response.json().catch(() => ({}))) as { result?: T; error?: { code?: string; message?: string } };
  if (response.status === 401) throw new DoResearchError("unauthorized", "The API token was rejected");
  if (!response.ok || json.result === undefined) {
    throw new DoResearchError("other", json.error?.message ?? `DoResearch returned HTTP ${response.status}`);
  }
  return json.result;
}

/** Open items in the Today list, most important first: priority, then due date. */
export async function todayItems(): Promise<{ total: number; items: ItemSummary[] }> {
  return callTool("list_items", { arguments: { today: true, status: "open", sort: "priority", limit: 12 } });
}

/** Marks an item done. The key makes a retried click harmless. */
export async function markDone(item: ItemSummary): Promise<void> {
  await callTool("update_item", {
    arguments: { id: item.id, status: "done" },
    idempotency_key: `raycast-widget/done/${item.id}/r${item.revision}`,
  });
}

/** Adds one to an item's counted progress; reaching the target marks it done in the app. */
export async function addProgress(item: ItemSummary): Promise<void> {
  await callTool("update_item", {
    arguments: { id: item.id, progress_add: 1 },
    expected_revision: item.revision,
    idempotency_key: `raycast-widget/progress/${item.id}/r${item.revision}`,
  });
}

/** Brings DoResearch to the front, launching it if needed. */
export function openApp(): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile("/usr/bin/open", ["-b", APP_BUNDLE_ID], (error) => (error ? reject(error) : resolve())),
  );
}
