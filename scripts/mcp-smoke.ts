// Real MCP client test: spawns the Manth MCP server over stdio and exercises every tool against the running app.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const runId = process.argv[2];
if (!runId) { console.error("Usage: node --experimental-strip-types scripts/mcp-smoke.ts <run_id>"); process.exit(2); }
const client = new Client({ name: "manth-smoke", version: "0.0.1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--experimental-strip-types", "scripts/mcp.ts"] }));
const tools = (await client.listTools()).tools.map((t) => t.name);
console.log("tools:", tools.join(", "));
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name, arguments: args });
  return { isError: !!r.isError, data: r.structuredContent as any, text: (r.content as any[])[0]?.text as string };
};
const st = await call("get_discovery_status", { discoveryId: runId });
console.log("status:", st.data.status, "capabilities:", st.data.capabilities.map((c: any) => `${c.capability} (${c.parts})`).join("; "));
const res = await call("get_discovery_results", { discoveryId: runId, limit: 3 });
console.log("results page:", res.data.items.map((p: any) => `${p.partNo} ${p.repository}`).join(", "), "next:", res.data.nextCursor);
const ui = await fetch(`http://127.0.0.1:3100/api/runs/${runId}`).then((r) => r.json());
const uiUrls = new Set(ui.evidence.map((e: any) => e.url));
const all = await call("get_discovery_results", { discoveryId: runId, limit: 20 });
const mcpUrls = all.data.items.flatMap((p: any) => p.evidence.map((e: any) => e.url));
console.log("evidence identical to UI:", mcpUrls.length > 0 && mcpUrls.every((u: string) => uiUrls.has(u)), `(${mcpUrls.length} links)`);
const ev = await call("get_repository_evidence", { discoveryId: runId, evidenceId: all.data.items[0].evidence[0].evidenceId });
console.log("evidence:", ev.data.evidence.repoFullName, ev.data.evidence.path, ev.data.evidence.sha.slice(0, 7));
const cmp = await call("compare_components", { discoveryId: runId, partIds: all.data.items.slice(0, 2).map((p: any) => p.partId) });
console.log("compare rows:", cmp.data.rows.map((r: any) => `${r.field}${r.same ? "=" : "≠"}`).join(" "));
const brief = await call("export_project_brief", { discoveryId: runId });
console.log("brief:", brief.data.markdown.split("\n")[0]);
const bad = await call("get_discovery_status", { discoveryId: "run_../../etc" });
console.log("invalid id rejected:", bad.isError, bad.text.slice(0, 80));
await client.close();
