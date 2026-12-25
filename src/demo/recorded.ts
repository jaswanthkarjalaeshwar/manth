// Real searches from 16 December 2026, served from files.
import dataset from "../../eval/dataset.json";
import results from "../../eval/results/2026-12-16T04-18-25/results.json";
import searches from "../../fixtures/recorded/searches.json";
import recordedShowcase from "../../fixtures/recorded/showcase.json";
import type { RunView } from "../discovery/runner.ts";

export type Found = { rank: number; repo: string; capability: string; via: string; fit: string; url: string; claim: string };
export type Listed = { id: string; idea: string; found: Found[] };

/** Code is only shown when its project names a license. */
export const showcase = { ...recordedShowcase, parts: recordedShowcase.parts.map((p) => (p.license || !p.evidence ? p : { ...p, evidence: null })) };

const views = searches as unknown as Record<string, RunView>;
export const recordedRun = (id: string): RunView | null => (Object.hasOwn(views, id) ? views[id]! : null);
export const fullSearches = Object.values(views).map((v) => ({ id: v.run.id, idea: v.run.idea, parts: v.recommendations.length }));

type Row = Found & { case: string; system: string };
const cases = (Array.isArray(dataset) ? dataset : (dataset as { cases: unknown }).cases) as { id: string; idea: string }[];
/* Two ideas are kept in full above. Two more only test nonsense and an attack. */
const SKIP = new Set(["e01", "e03", "e18", "e19"]);
export const listed: Listed[] = cases
  .filter((c) => !SKIP.has(c.id))
  .map((c) => ({ id: c.id, idea: c.idea, found: (results.rows as Row[]).filter((r) => r.case === c.id && r.system === "manth") }));

/** The picture route only fetches pictures of projects and people that are part of the demo. */
const repos = new Set([...Object.values(views).flatMap((v) => v.recommendations.map((r) => r.repoFullName)), ...showcase.parts.map((p) => p.repo), ...listed.flatMap((l) => l.found.map((f) => f.repo))]);
const people = new Set([...[...repos].map((r) => r.split("/")[0]!), ...showcase.parts.flatMap((p) => (p.lineage[1] ? [p.lineage[1].split(" ")[0]!] : []))]);
export const demoPicture = (q: URLSearchParams) => (q.get("avatar") ? people.has(q.get("avatar")!) : repos.has(q.get("repo") ?? ""));
