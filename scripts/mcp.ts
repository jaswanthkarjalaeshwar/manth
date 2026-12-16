// Manth MCP server (stdio, local only). A thin adapter over the local /api/v1: it holds no credentials and no
// business logic, so agents receive exactly the evidence the UI shows. Requires the app running (npm run dev/start).
// Configure a client with: command "node", args ["--experimental-strip-types", "<repo>/scripts/mcp.ts"].
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = (process.env.MANTH_URL || "http://127.0.0.1:3100").replace(/\/+$/, "");
if (!/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(BASE)) {
  console.error("MANTH_URL must be a loopback address; remote access is not supported.");
  process.exit(2);
}

async function api(method: "GET" | "POST", path: string, body?: unknown) {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/v1${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return { isError: true, content: [{ type: "text" as const, text: `Manth is not reachable at ${BASE}. Start it with npm run dev.` }] };
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(json) }] };
  return { content: [{ type: "text" as const, text: JSON.stringify(json) }], structuredContent: json as Record<string, unknown> };
}

const server = new McpServer({ name: "manth", version: "0.1.0" });
const id = z.string().describe("Discovery id, e.g. run_0123456789abcdef");

server.registerTool(
  "discover_components",
  {
    description: "Start finding open-source building blocks for a software idea. Returns a discoveryId at once; poll get_discovery_status until done. Read-only, public GitHub, bounded budget.",
    inputSchema: {
      idea: z.string().min(8).max(1200).describe("The software idea in plain language"),
      language: z.string().max(40).optional(),
      permissiveOnly: z.boolean().optional(),
      idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
    },
  },
  async (a) => api("POST", "/discoveries", { idea: a.idea, idempotencyKey: a.idempotencyKey, constraints: { language: a.language, license: a.permissiveOnly ? "permissive" : "any", excludeArchived: true } }),
);
server.registerTool("get_discovery_status", { description: "Status, capabilities with intent, usage and uncovered capabilities for a discovery.", inputSchema: { discoveryId: id } }, async (a) =>
  api("GET", `/discoveries/${encodeURIComponent(a.discoveryId)}`),
);
server.registerTool(
  "get_discovery_results",
  {
    description: "Ranked parts with claims, fit, pinned evidence links, lineage and caveats. Paginated.",
    inputSchema: { discoveryId: id, capabilityId: z.string().optional(), cursor: z.string().optional(), limit: z.number().int().min(1).max(20).optional() },
  },
  async (a) => {
    const q = new URLSearchParams();
    if (a.capabilityId) q.set("capability", a.capabilityId);
    if (a.cursor) q.set("cursor", a.cursor);
    if (a.limit) q.set("limit", String(a.limit));
    return api("GET", `/discoveries/${encodeURIComponent(a.discoveryId)}/results?${q}`);
  },
);
server.registerTool(
  "get_repository_evidence",
  { description: "Full evidence record (pinned commit, path, lines, excerpt, limitations) for one evidence id in a discovery.", inputSchema: { discoveryId: id, evidenceId: z.string() } },
  async (a) => api("GET", `/discoveries/${encodeURIComponent(a.discoveryId)}/evidence/${encodeURIComponent(a.evidenceId)}`),
);
server.registerTool(
  "compare_components",
  { description: "Align 2 or 3 parts field by field, marking which fields are the same.", inputSchema: { discoveryId: id, partIds: z.array(z.string()).min(2).max(3) } },
  async (a) => api("POST", `/discoveries/${encodeURIComponent(a.discoveryId)}/compare`, { partIds: a.partIds }),
);
server.registerTool(
  "export_project_brief",
  { description: "The discovery as a Markdown brief (default) or versioned JSON document for another agent.", inputSchema: { discoveryId: id, format: z.enum(["markdown", "json"]).optional() } },
  async (a) => api("GET", `/discoveries/${encodeURIComponent(a.discoveryId)}/brief?format=${a.format ?? "markdown"}`),
);
server.registerTool("cancel_discovery", { description: "Cancel a running discovery; results so far are kept.", inputSchema: { discoveryId: id } }, async (a) =>
  api("POST", `/discoveries/${encodeURIComponent(a.discoveryId)}/cancel`),
);

await server.connect(new StdioServerTransport());
