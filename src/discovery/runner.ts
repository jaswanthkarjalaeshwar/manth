// Run lifecycle: idempotent enqueue, single claim, durable events, cancellation, bounded budgets,
// partial results, restart recovery. The worker runs in-process (PGlite is single-connection).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Evidence,
  IdeaInput,
  Repository,
  Recommendation,
  Requirement,
  Run,
  RunEvent,
  type Mode,
} from "../core/contracts.ts";
import { loadConfig, type Config } from "../core/config.ts";
import type { Db } from "../core/db.ts";
import { newId } from "../core/safety.ts";
import { GitHubClient, fixtureTransport, liveTransport, type Transport, type TransportResponse } from "../github/client.ts";
import { Broker, StopRun } from "./broker.ts";
import { rank, type Uncovered } from "./rank.ts";
import { detectLanguage, extractRequirements } from "./requirements.ts";
import { deterministicStrategy, modelStrategy, type Strategy } from "./strategies.ts";
import { semanticStrategy } from "./semantic.ts";

export const FIXTURE_FILE = "fixtures/recorded/github.json";
export const FIXTURE_META = "fixtures/recorded/meta.json";

export type RunView = {
  run: Run;
  requirements: Requirement[];
  events: RunEvent[];
  recommendations: Recommendation[];
  evidence: Evidence[];
  uncovered: Uncovered[];
  excluded: { repo: string; reason: string }[];
  repos: Record<string, Repository>; // metadata for recommended repositories, keyed by full name
};

export async function createRun(
  db: Db,
  input: { idea: string; constraints?: unknown; requirements?: Requirement[]; idempotencyKey?: string },
  cfg: Config = loadConfig(),
): Promise<{ id: string; created: boolean }> {
  const parsed = IdeaInput.parse({ idea: input.idea, constraints: input.constraints });
  if (input.idempotencyKey) {
    const [existing] = await db.query<{ id: string }>("SELECT id FROM runs WHERE idempotency_key = $1", [input.idempotencyKey]);
    if (existing) return { id: existing.id, created: false };
  }
  const constraints = { ...parsed.constraints, language: parsed.constraints.language || detectLanguage(parsed.idea) };
  const reqs = (input.requirements?.length ? input.requirements.map((r) => Requirement.parse(r)) : extractRequirements(parsed.idea)).slice(0, 6);
  const id = newId("run");
  const strategy = cfg.mode === "fixture" || !cfg.model ? "deterministic" : `${cfg.strategy}:${cfg.model.name}`;
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO runs (id, idempotency_key, idea, constraints, mode, status, strategy, usage) VALUES ($1,$2,$3,$4,$5,'queued',$6,$7)`,
      [id, input.idempotencyKey ?? null, parsed.idea, JSON.stringify(constraints), cfg.mode, strategy, JSON.stringify(zeroUsage())],
    );
    let i = 0;
    for (const r of reqs) await tx.query("INSERT INTO requirements (id, run_id, position, data) VALUES ($1,$2,$3,$4)", [r.id, id, i++, JSON.stringify(r)]);
  });
  return { id, created: true };
}

const zeroUsage = () => ({ githubRequests: 0, modelCalls: 0, estimatedModelTokens: 0, reportedModelTokens: null as number | null });

export async function requestCancel(db: Db, id: string) {
  const rows = await db.query<{ status: string }>(
    `UPDATE runs SET cancel_requested = true, status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END, updated_at = now()
     WHERE id = $1 RETURNING status`,
    [id],
  );
  return rows[0]?.status ?? null;
}

export async function setDecision(db: Db, runId: string, recId: string, decision: "none" | "saved" | "rejected") {
  const rows = await db.query(
    `UPDATE recommendations SET data = jsonb_set(data, '{decision}', to_jsonb($3::text)) WHERE id = $1 AND run_id = $2 RETURNING id`,
    [recId, runId, decision],
  );
  return rows.length > 0;
}

function toRun(r: Record<string, any>): Run {
  return Run.parse({
    id: r.id,
    idea: r.idea,
    constraints: r.constraints,
    mode: r.mode,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    error: r.error,
    usage: r.usage,
    strategy: r.strategy,
  });
}

export async function listRuns(db: Db, limit = 8) {
  const rows = await db.query<Record<string, any>>("SELECT * FROM runs ORDER BY created_at DESC LIMIT $1", [limit]);
  return rows.map(toRun);
}

export async function getRunView(db: Db, id: string, afterSeq = -1): Promise<RunView | null> {
  const [row] = await db.query<Record<string, any>>("SELECT * FROM runs WHERE id = $1", [id]);
  if (!row) return null;
  const reqs = await db.query<{ data: unknown }>("SELECT data FROM requirements WHERE run_id = $1 ORDER BY position", [id]);
  const events = await db.query<{ data: unknown }>("SELECT data FROM run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq", [id, afterSeq]);
  const recs = await db.query<{ data: unknown }>("SELECT data FROM recommendations WHERE run_id = $1", [id]);
  const ev = await db.query<{ data: Record<string, unknown> }>("SELECT data FROM evidence WHERE run_id = $1 ORDER BY created_at", [id]);
  const recRows = recs.map((r) => Recommendation.parse(r.data));
  const repoRows = recRows.length
    ? await db.query<{ data: unknown }>("SELECT data FROM repositories WHERE id = ANY($1)", [recRows.map((r) => r.repoId)])
    : [];
  const repos: Record<string, Repository> = {};
  for (const r of repoRows) {
    const p = Repository.safeParse(r.data);
    if (p.success) repos[p.data.fullName] = p.data;
  }
  const outcome = (row.outcome ?? { uncovered: [], excluded: [] }) as { uncovered: Uncovered[]; excluded: { repo: string; reason: string }[] };
  return {
    run: toRun(row),
    requirements: reqs.map((r) => Requirement.parse(r.data)),
    events: events.map((e) => RunEvent.parse(e.data)),
    recommendations: recRows.sort((a, b) => a.rank - b.rank),
    evidence: ev.map((e) => Evidence.parse(e.data)),
    uncovered: outcome.uncovered,
    excluded: outcome.excluded,
    repos,
  };
}

export function loadFixture(): Record<string, TransportResponse> {
  const p = resolve(process.cwd(), FIXTURE_FILE);
  if (!existsSync(p)) return {};
  return JSON.parse(readFileSync(p, "utf8"));
}

export type Deps = { transport?: Transport; strategy?: Strategy; cfg?: Config; workerId?: string };

/** Claim one queued run (atomic) and execute it. Returns the run id, or null if none queued. */
export async function processNext(db: Db, deps: Deps = {}): Promise<string | null> {
  const worker = deps.workerId ?? `w_${process.pid}`;
  const [row] = await db.query<Record<string, any>>(
    `UPDATE runs SET status = 'running', claimed_by = $1, attempts = attempts + 1, updated_at = now()
     WHERE id = (SELECT id FROM runs WHERE status = 'queued' AND cancel_requested = false ORDER BY created_at LIMIT 1)
       AND status = 'queued'
     RETURNING *`,
    [worker],
  );
  if (!row) return null;
  await execute(db, toRun(row), deps);
  return row.id as string;
}

async function execute(db: Db, run: Run, deps: Deps) {
  const cfg = deps.cfg ?? loadConfig();
  const mode: Mode = run.mode;
  const transport = deps.transport ?? (mode === "fixture" ? fixtureTransport(loadFixture()) : liveTransport(cfg.github.token));
  const gh = new GitHubClient(transport, { maxRequests: cfg.budget.githubRequests });
  const reqs = (await db.query<{ data: unknown }>("SELECT data FROM requirements WHERE run_id = $1 ORDER BY position", [run.id])).map((r) =>
    Requirement.parse(r.data),
  );
  const broker = new Broker({
    runId: run.id,
    db,
    gh,
    requirements: reqs,
    language: run.constraints.language,
    budget: cfg.budget,
    lexicalGate: !run.strategy.startsWith("semantic:"),
    isCancelled: async () => {
      const [r] = await db.query<{ c: boolean }>("SELECT cancel_requested c FROM runs WHERE id = $1", [run.id]);
      return !!r?.c;
    },
  });
  const strategy =
    deps.strategy ??
    (run.strategy.startsWith("semantic:") && cfg.model
      ? semanticStrategy(cfg.model)
      : run.strategy.startsWith("model:") && cfg.model
        ? modelStrategy(cfg.model)
        : deterministicStrategy);
  await broker.emit("run_started", `Started ${mode} discovery for ${reqs.filter((r) => r.status === "active").length} capabilities`);
  await broker.emit("requirements_set", reqs.filter((r) => r.status === "active").map((r) => r.capability).join(" · "));

  let status: Run["status"] = "completed";
  let error: string | null = null;
  try {
    await strategy.run(broker, reqs, run.idea);
  } catch (e) {
    if (e instanceof StopRun) {
      if (e.reason === "cancelled") status = "cancelled";
      else {
        status = "partial";
        error =
          e.reason === "quota"
            ? "GitHub rate limit reached. Results so far are kept; try again after the limit resets."
            : e.reason === "time"
              ? "Time budget reached. Results so far are kept."
              : "Request budget reached. Results so far are kept.";
        await broker.emit("budget_exhausted", error);
      }
    } else {
      status = "failed";
      error = (e as Error).message.slice(0, 300);
    }
  }

  const { recommendations, uncovered, excluded } = rank({
    requirements: broker.requirements,
    judgments: broker.judgments,
    repos: broker.repos,
    origins: broker.origins,
    evidence: broker.evidence,
    trees: broker.trees,
    constraints: run.constraints,
  });
  if (status === "failed" && recommendations.length) status = "partial";
  if (status === "completed" && broker.notice) error = broker.notice.slice(0, 300);
  if (status === "completed" && broker.degraded.length) {
    status = "partial";
    error = `Some steps failed and were skipped: ${broker.degraded.join("; ")}`.slice(0, 300);
  }
  const usage = {
    githubRequests: gh.usage.requests,
    modelCalls: broker.modelCalls,
    estimatedModelTokens: broker.estimatedTokens,
    reportedModelTokens: broker.reportedTokens,
  };
  await db.transaction(async (tx) => {
    for (const r of recommendations) await tx.query("INSERT INTO recommendations (id, run_id, data) VALUES ($1,$2,$3)", [r.id, run.id, JSON.stringify(r)]);
    await tx.query("UPDATE runs SET status = $2, error = $3, usage = $4, outcome = $5, updated_at = now() WHERE id = $1", [
      run.id,
      status,
      error,
      JSON.stringify(usage),
      JSON.stringify({ uncovered, excluded }),
    ]);
  });
  await broker.emit(
    "ranking",
    `Ranked ${recommendations.length} verified candidates across ${broker.requirements.filter((r) => r.status === "active").length - uncovered.length} capabilities`,
  );
  await broker.emit(
    status === "cancelled" ? "run_cancelled" : status === "failed" ? "run_failed" : "run_finished",
    status === "cancelled" ? "Cancelled. Results so far are kept." : status === "failed" ? `Failed: ${error}` : `Finished (${status})`,
  );
}

/** Runs left "running" by a dead process are closed honestly, never re-run silently. */
export async function recoverInterrupted(db: Db) {
  await db.query(
    `UPDATE runs SET status = 'failed', error = 'Interrupted by a restart before finishing.', updated_at = now() WHERE status = 'running'`,
  );
}

const g = globalThis as unknown as { __manthWorker?: boolean };
export function ensureWorker(getDb: () => Promise<Db>) {
  if (g.__manthWorker) return;
  g.__manthWorker = true;
  let busy = false;
  void getDb().then(async (db) => {
    await recoverInterrupted(db);
    const days = Number(process.env.MANTH_RETENTION_DAYS);
    if (days > 0) {
      const { purgeOlderThan } = await import("../ops/metrics.ts");
      await purgeOlderThan(db, days);
    }
  });
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const db = await getDb();
      while (await processNext(db)) {
        /* drain queue */
      }
    } catch (e) {
      console.error("[manth worker]", (e as Error).message);
    } finally {
      busy = false;
    }
  }, 400).unref?.();
}
