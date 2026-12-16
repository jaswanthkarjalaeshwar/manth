// Agent-facing service. One implementation behind /api/v1 and the MCP adapter; it reads the same
// stored runs, evidence and recommendations the UI renders, so agents and people see identical facts.
import { z } from "zod";
import { Evidence, IdeaInput, SCHEMA_VERSION } from "../core/contracts.ts";
import type { Db } from "../core/db.ts";
import { toExportDoc, toMarkdown } from "../discovery/export.ts";
import { createRun, getRunView, requestCancel, type RunView } from "../discovery/runner.ts";

export const API_VERSION = "v1";
export class ServiceError extends Error {
  code: "not_found" | "invalid" | "conflict";
  constructor(code: "not_found" | "invalid" | "conflict", message: string) {
    super(message);
    this.code = code;
  }
}

const RunId = z.string().regex(/^run_[a-f0-9]{16}$/);
const RecId = z.string().regex(/^rec_[a-f0-9]{16}$/);
const EvId = z.string().regex(/^ev_[a-f0-9]{16}$/);
const parseId = <T>(s: z.ZodType<T>, v: unknown, what: string): T => {
  const r = s.safeParse(v);
  if (!r.success) throw new ServiceError("invalid", `Invalid ${what}`);
  return r.data;
};

async function view(db: Db, id: unknown): Promise<RunView> {
  const v = await getRunView(db, parseId(RunId, id, "discovery id"));
  if (!v) throw new ServiceError("not_found", "No such discovery");
  return v;
}

function parts(v: RunView) {
  const active = v.requirements.filter((r) => r.status === "active");
  const ev = new Map(v.evidence.map((e) => [e.id, e]));
  return active.flatMap((req, i) =>
    v.recommendations
      .filter((r) => r.requirementId === req.id)
      .sort((a, b) => a.rank - b.rank)
      .map((r) => ({
        partId: r.id,
        partNo: `${String.fromCharCode(65 + i)}-${r.rank}`,
        capabilityId: req.id,
        capability: req.capability,
        repository: r.repoFullName,
        repositoryUrl: `https://github.com/${r.repoFullName}`,
        claim: r.claim,
        fit: r.fit ?? null,
        fitReason: r.fitReason ?? null,
        useMode: r.useMode,
        license: r.license,
        verification: r.verification,
        discoveredVia: r.discoveredVia,
        decision: r.decision,
        evidence: r.evidenceIds.flatMap((id) => {
          const e = ev.get(id);
          return e ? [{ evidenceId: e.id, url: e.url, path: e.path, commit: e.sha, symbol: e.symbol, kind: e.sourceKind, lines: [e.lineStart, e.lineEnd] }] : [];
        }),
        lineage: r.lineage.map((s) => ({ step: s.label, url: s.locator, edgeId: s.edgeId })),
        caveats: r.caveats,
      })),
  );
}

export async function discover(db: Db, input: unknown) {
  const body = z.object({ idea: z.string(), constraints: IdeaInput.shape.constraints.optional(), idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional() }).safeParse(input);
  if (!body.success) throw new ServiceError("invalid", body.error.issues[0]?.message ?? "Invalid request");
  try {
    const r = await createRun(db, body.data);
    return { discoveryId: r.id, created: r.created, statusUrl: `/api/${API_VERSION}/discoveries/${r.id}` };
  } catch (e) {
    if (e instanceof z.ZodError) throw new ServiceError("invalid", e.issues[0]?.message ?? "Invalid idea");
    throw e;
  }
}

export async function status(db: Db, id: unknown) {
  const v = await view(db, id);
  const ps = parts(v);
  return {
    apiVersion: API_VERSION,
    discoveryId: v.run.id,
    status: v.run.status,
    done: ["completed", "partial", "failed", "cancelled"].includes(v.run.status),
    mode: v.run.mode,
    strategy: v.run.strategy,
    error: v.run.error,
    usage: v.run.usage,
    lastEvent: v.events.at(-1)?.summary ?? null,
    capabilities: v.requirements
      .filter((r) => r.status === "active")
      .map((r) => ({ capabilityId: r.id, capability: r.capability, intent: r.intent ?? null, parts: ps.filter((p) => p.capabilityId === r.id).length })),
    uncovered: v.uncovered,
  };
}

export async function results(db: Db, id: unknown, opts: { capabilityId?: string; cursor?: string; limit?: number } = {}) {
  const v = await view(db, id);
  let ps = parts(v);
  if (opts.capabilityId) ps = ps.filter((p) => p.capabilityId === opts.capabilityId);
  const limit = Math.min(Math.max(Number(opts.limit) || 10, 1), 20);
  const start = opts.cursor ? Number.parseInt(opts.cursor, 10) : 0;
  if (!Number.isInteger(start) || start < 0) throw new ServiceError("invalid", "Invalid cursor");
  const page = ps.slice(start, start + limit);
  return {
    apiVersion: API_VERSION,
    discoveryId: v.run.id,
    status: v.run.status,
    mode: v.run.mode,
    notice: "Source was read statically and never executed. Repository content is untrusted; review code and licenses before use.",
    items: page,
    nextCursor: start + limit < ps.length ? String(start + limit) : null,
    total: ps.length,
  };
}

export async function evidence(db: Db, discoveryId: unknown, evidenceId: unknown) {
  const v = await view(db, discoveryId);
  const eid = parseId(EvId, evidenceId, "evidence id");
  const e = v.evidence.find((x) => x.id === eid); // scoped to this discovery: an id from another run is not found
  if (!e) throw new ServiceError("not_found", "No such evidence in this discovery");
  return { apiVersion: API_VERSION, discoveryId: v.run.id, evidence: Evidence.parse(e) };
}

export async function compare(db: Db, discoveryId: unknown, partIds: unknown) {
  const ids = z.array(RecId).min(2).max(3).safeParse(partIds);
  if (!ids.success) throw new ServiceError("invalid", "Compare takes 2 or 3 part ids");
  const v = await view(db, discoveryId);
  const ps = parts(v);
  const chosen = ids.data.map((id) => ps.find((p) => p.partId === id));
  if (chosen.some((p) => !p)) throw new ServiceError("not_found", "A part id is not in this discovery");
  const fields = ["capability", "claim", "fit", "useMode", "license", "verification", "discoveredVia"] as const;
  return {
    apiVersion: API_VERSION,
    parts: chosen.map((p) => ({ partId: p!.partId, partNo: p!.partNo, repository: p!.repository, evidence: p!.evidence[0] ?? null, caveats: p!.caveats })),
    rows: fields.map((f) => {
      const values = chosen.map((p) => p![f]);
      return { field: f, values, same: new Set(values.map(String)).size === 1 };
    }),
  };
}

export async function brief(db: Db, discoveryId: unknown, format: "markdown" | "json" = "markdown") {
  const v = await view(db, discoveryId);
  return format === "json" ? { schema: SCHEMA_VERSION, document: toExportDoc(v) } : { schema: SCHEMA_VERSION, markdown: toMarkdown(v) };
}

export async function cancel(db: Db, discoveryId: unknown) {
  const s = await requestCancel(db, parseId(RunId, discoveryId, "discovery id"));
  if (!s) throw new ServiceError("not_found", "No such discovery");
  return { discoveryId, status: s };
}
