// Typed relationship store over PostgreSQL. Stable IDs, deduplicated edges, provenance on every edge.
import { createHash } from "node:crypto";
import { Edge, type Developer, type Repository } from "../core/contracts.ts";
import type { Db } from "../core/db.ts";

type Q = Pick<Db, "query">;

export function edgeId(kind: string, from: string, to: string) {
  return "edge_" + createHash("sha256").update(`${kind}|${from}|${to}`).digest("hex").slice(0, 16);
}

export async function upsertRepo(db: Q, repo: Repository, source: "fixture" | "live") {
  await db.query(
    `INSERT INTO repositories (id, full_name, data, observed_at, source) VALUES ($1,$2,$3,now(),$4)
     ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, data = EXCLUDED.data, observed_at = now(), source = EXCLUDED.source`,
    [repo.id, repo.fullName, JSON.stringify(repo), source],
  );
}

export async function upsertDeveloper(db: Q, dev: Developer, source: "fixture" | "live") {
  await db.query(
    `INSERT INTO developers (id, login, observed_at, source) VALUES ($1,$2,now(),$3)
     ON CONFLICT (id) DO UPDATE SET login = EXCLUDED.login, observed_at = now()`,
    [dev.id, dev.login, source],
  );
}

export async function addEdge(
  db: Q,
  e: Omit<Edge, "id" | "observedAt"> & { observedAt?: string },
  source: "fixture" | "live",
): Promise<Edge> {
  const edge = Edge.parse({ ...e, id: edgeId(e.kind, e.from, e.to), observedAt: e.observedAt ?? new Date().toISOString() });
  await db.query(
    `INSERT INTO edges (id, kind, from_ref, to_ref, status, source_locator, source_revision, observed_at, evidence_id, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (kind, from_ref, to_ref) DO UPDATE SET observed_at = EXCLUDED.observed_at,
       source_locator = EXCLUDED.source_locator, evidence_id = COALESCE(EXCLUDED.evidence_id, edges.evidence_id)`,
    [edge.id, edge.kind, edge.from, edge.to, edge.status, edge.sourceLocator, edge.sourceRevision, edge.observedAt, edge.evidenceId, source],
  );
  return edge;
}

export async function getEdges(db: Q, ids: string[]): Promise<Edge[]> {
  if (!ids.length) return [];
  const rows = await db.query<Record<string, unknown>>("SELECT * FROM edges WHERE id = ANY($1)", [ids]);
  return rows.map((r) =>
    Edge.parse({
      id: r.id,
      kind: r.kind,
      from: r.from_ref,
      to: r.to_ref,
      status: r.status,
      sourceLocator: r.source_locator,
      sourceRevision: r.source_revision,
      observedAt: new Date(r.observed_at as string).toISOString(),
      evidenceId: r.evidence_id,
    }),
  );
}

export async function countGraph(db: Q) {
  const [r] = await db.query<{ repos: number; devs: number; edges: number }>(
    "SELECT (SELECT count(*) FROM repositories)::int repos, (SELECT count(*) FROM developers)::int devs, (SELECT count(*) FROM edges)::int edges",
  );
  return r!;
}

export const ref = {
  repo: (id: number) => `repo:${id}`,
  dev: (id: number) => `dev:${id}`,
  pkg: (eco: string, name: string) => `pkg:${eco}:${name}`,
  cap: (id: string) => `cap:${id}`,
};
