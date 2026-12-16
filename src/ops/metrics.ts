// Operational metrics computed only from stored runs and events. Formulas are documented in docs/OPERATIONS.md.
import type { Db } from "../core/db.ts";
import { getRunView, listRuns } from "../discovery/runner.ts";

export type OpsRow = {
  id: string; idea: string; mode: string; strategy: string; status: string; error: string | null; createdAt: string;
  durationS: number | null; firstVerifiedS: number | null; parts: number; viaGraph: number; saved: number; rejected: number;
  githubRequests: number; modelCalls: number; reportedTokens: number | null; rejectedToolCalls: number;
};

export async function opsRows(db: Db, limit = 50): Promise<OpsRow[]> {
  const out: OpsRow[] = [];
  for (const r of await listRuns(db, limit)) {
    const v = (await getRunView(db, r.id))!;
    const start = v.events[0] ? Date.parse(v.events[0].at) : null;
    const end = v.events.at(-1) ? Date.parse(v.events.at(-1)!.at) : null;
    const verified = new Set(v.evidence.filter((e) => e.verified).map((e) => e.id));
    const firstV = v.events.find((e) => e.kind === "source_read" && e.evidenceIds.some((id) => verified.has(id)));
    out.push({
      id: r.id,
      idea: r.idea.length > 80 ? r.idea.slice(0, 79) + "…" : r.idea,
      mode: r.mode,
      strategy: r.strategy,
      status: r.status,
      error: r.error,
      createdAt: r.createdAt,
      durationS: start && end && ["completed", "partial", "failed", "cancelled"].includes(r.status) ? Math.round((end - start) / 100) / 10 : null,
      firstVerifiedS: start && firstV ? Math.round((Date.parse(firstV.at) - start) / 100) / 10 : null,
      parts: v.recommendations.length,
      viaGraph: v.recommendations.filter((x) => x.discoveredVia === "graph").length,
      saved: v.recommendations.filter((x) => x.decision === "saved").length,
      rejected: v.recommendations.filter((x) => x.decision === "rejected").length,
      githubRequests: r.usage.githubRequests,
      modelCalls: r.usage.modelCalls,
      reportedTokens: r.usage.reportedModelTokens,
      rejectedToolCalls: v.events.filter((e) => e.kind === "tool_rejected").length,
    });
  }
  return out;
}

/** Deletes a run and every private record tied to it. Public graph facts (repositories, developers, edges) stay. */
export async function deleteRun(db: Db, id: string) {
  return db.transaction(async (tx) => {
    await tx.query("DELETE FROM evidence WHERE run_id = $1", [id]);
    const r = await tx.query("DELETE FROM runs WHERE id = $1 RETURNING id", [id]); // cascades events, requirements, recommendations
    return r.length > 0;
  });
}

/** Retention: delete runs older than N days. Returns the number removed. */
export async function purgeOlderThan(db: Db, days: number) {
  const old = await db.query<{ id: string }>("SELECT id FROM runs WHERE created_at < now() - ($1 || ' days')::interval AND status NOT IN ('queued','running')", [String(days)]);
  for (const r of old) await deleteRun(db, r.id);
  return old.length;
}

/** Quota check before creating a run. Returns a reason when refused. */
export async function quotaRefusal(db: Db, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const maxQueued = Number(env.MANTH_MAX_QUEUED) || 3;
  const perHour = Number(env.MANTH_MAX_RUNS_PER_HOUR) || 30;
  const [q] = await db.query<{ queued: number; last_hour: number }>(
    "SELECT (SELECT count(*) FROM runs WHERE status IN ('queued','running'))::int queued, (SELECT count(*) FROM runs WHERE created_at > now() - interval '1 hour')::int last_hour",
  );
  if (q!.queued >= maxQueued) return `${q!.queued} discoveries are already queued or running (limit ${maxQueued}). Wait for one to finish or cancel it.`;
  if (q!.last_hour >= perHour) return `${q!.last_hour} discoveries started in the last hour (limit ${perHour}). Try again later.`;
  return null;
}
