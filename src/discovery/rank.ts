// Host-side ranking and recommendation assembly. Independent of model output: only verified
// evidence can support a recommendation, and lineage is built from stored events and edges.
import { PERMISSIVE, type Evidence, type IdeaInput, type Recommendation, type Repository, type Requirement } from "../core/contracts.ts";
import { isSafeExternalUrl, newId, repoUrl, userUrl } from "../core/safety.ts";
import type { Judgment, Origin } from "./broker.ts";

const COPYLEFT = /^(A?GPL|LGPL|EUPL|SSPL|OSL)/i;
const YEAR = 365 * 24 * 3600 * 1000;

export type RankInput = {
  requirements: Requirement[];
  repos: Map<string, Repository>;
  origins: Map<string, Origin>;
  evidence: (Evidence & { requirementId: string })[];
  trees: Map<string, { path: string; size: number }[]>;
  constraints: IdeaInput["constraints"];
  judgments?: Map<string, Judgment>;
  now?: number;
};

export type Uncovered = { requirementId: string; capability: string; reason: string };

export function rank(input: RankInput): { recommendations: Recommendation[]; uncovered: Uncovered[]; excluded: { repo: string; reason: string }[] } {
  const now = input.now ?? Date.now();
  const recs: Recommendation[] = [];
  const uncovered: Uncovered[] = [];
  const excluded: { repo: string; reason: string }[] = [];

  for (const req of input.requirements.filter((r) => r.status === "active")) {
    const byRepo = new Map<string, (Evidence & { requirementId: string })[]>();
    for (const e of input.evidence) {
      if (e.requirementId !== req.id || !e.verified || !isSafeExternalUrl(e.url)) continue;
      byRepo.set(e.repoFullName, [...(byRepo.get(e.repoFullName) ?? []), e]);
    }
    const scored: { rec: Recommendation; score: number }[] = [];
    const judged = !!input.judgments && [...input.judgments.keys()].some((k) => k.startsWith(`${req.id}|`));
    for (const [fullName, evs] of byRepo) {
      const repo = input.repos.get(fullName);
      const origin = input.origins.get(fullName);
      if (!repo || !origin) continue;
      // When a model judged this requirement, only parts it judged to fit are recommended.
      const j = input.judgments?.get(`${req.id}|${fullName}`);
      if (judged && (!j || j.fit === "none")) continue;
      // Hard constraints exclude; unknowns are kept and stated.
      const caveats: string[] = [];
      if (input.constraints.excludeArchived && repo.archived) {
        excluded.push({ repo: fullName, reason: "archived" });
        continue;
      }
      const lang = input.constraints.language?.trim();
      if (lang) {
        if (!repo.language) caveats.push(`Primary language unknown; your constraint is ${lang}.`);
        else if (repo.language.toLowerCase() !== lang.toLowerCase()) {
          excluded.push({ repo: fullName, reason: `language ${repo.language}, not ${lang}` });
          continue;
        }
      }
      const permissive = !!repo.license && PERMISSIVE.has(repo.license);
      if (input.constraints.license === "permissive" && repo.license && !permissive) {
        excluded.push({ repo: fullName, reason: `license ${repo.license} is not permissive` });
        continue;
      }
      if (!repo.license) caveats.push("No license detected. Treat as all rights reserved: study only.");
      else if (COPYLEFT.test(repo.license)) caveats.push(`${repo.license} is copyleft; reuse carries obligations.`);
      const age = repo.pushedAt ? now - Date.parse(repo.pushedAt) : Infinity;
      if (age > 2 * YEAR) caveats.push(`No pushes since ${repo.pushedAt?.slice(0, 10) ?? "unknown"}.`);
      if (repo.fork) caveats.push("This repository is a fork.");
      const tree = input.trees.get(fullName) ?? [];
      if (tree.some((p) => /(^|\/)(tests?|__tests__)\/|\.(test|spec)\./i.test(p.path))) caveats.push("Has test files; they were not run.");

      const best = [...evs].sort((a, b) => kindScore(b.sourceKind) - kindScore(a.sourceKind))[0]!;
      const matched = req.keywords.filter((k) => best.excerpt.toLowerCase().includes(k.toLowerCase()));
      let score = kindScore(best.sourceKind) * 2 + matched.length + (j ? (j.fit === "strong" ? 20 : 10) : 0);
      if (age < YEAR) score += 1;
      if (origin.via === "graph" || origin.via === "trend") score += 0.5; // coverage beyond plain search; secondary
      score += Math.min(Math.log10(repo.stars + 1), 3) * 0.2; // popularity is a tiebreak, not relevance

      const hasManifest = tree.some((p) => /^(package\.json|pyproject\.toml|setup\.py|cargo\.toml|go\.mod)$/i.test(p.path));
      const useMode: Recommendation["useMode"] = !permissive ? "study" : repo.stars >= 50 && age < YEAR && hasManifest ? "install" : "adapt";

      const via = origin.via === "search" ? `search for "${origin.query}"` : origin.via === "trend" ? `Trendshift's trending "${origin.topic}" topic` : `${origin.login}, a contributor to ${origin.parent}`;
      const rationale = j
        ? `${j.reason} Found through ${via}.`
        : `The excerpt from ${best.path} mentions ${matched.length ? matched.map((m) => `"${m}"`).join(", ") : "the requirement"}. Found through ${via}.`;

      scored.push({
        score,
        rec: {
          id: newId("rec"),
          requirementId: req.id,
          repoId: repo.id,
          repoFullName: fullName,
          claim: best.claim,
          evidenceIds: evs.map((e) => e.id),
          lineage: lineage(origin, fullName, best),
          discoveredVia: origin.via,
          license: repo.license,
          useMode,
          caveats: caveats.slice(0, 8),
          verification: best.sourceKind === "docs" ? "docs-only" : "source-verified",
          rationale: rationale.slice(0, 400),
          rank: 0,
          decision: "none",
          ...(j && j.fit !== "none" ? { fit: j.fit, fitReason: j.reason.slice(0, 300), ...(j.plain ? { plain: j.plain.slice(0, 400) } : {}) } : {}),
        },
      });
    }
    scored.sort((a, b) => b.score - a.score);
    scored.slice(0, 5).forEach((s, i) => recs.push({ ...s.rec, rank: i + 1 }));
    if (!scored.length) {
      const inspected = input.evidence.filter((e) => e.requirementId === req.id).length;
      uncovered.push({
        requirementId: req.id,
        capability: req.capability,
        reason: inspected ? `Inspected ${inspected} file${inspected === 1 ? "" : "s"}; none supported this capability within your constraints.` : "No repository reached source inspection: search found nothing usable, or the budget ran out first.",
      });
    }
  }
  return { recommendations: recs, uncovered, excluded };
}

function kindScore(k: Evidence["sourceKind"]) {
  return k === "code" ? 3 : k === "test" ? 2 : k === "manifest" ? 1.5 : 1;
}

function lineage(origin: Origin, fullName: string, ev: Evidence): Recommendation["lineage"] {
  const steps: Recommendation["lineage"] = [];
  if (origin.via === "search") {
    steps.push({ edgeId: null, label: `Search "${origin.query}" returned ${fullName}`, locator: repoUrl(fullName) });
  } else if (origin.via === "trend") {
    steps.push({ edgeId: null, label: `Trending on Trendshift in "${origin.topic}"`, locator: "https://github.com/" + fullName });
    steps.push({ edgeId: null, label: `Verified ${fullName} on GitHub`, locator: repoUrl(fullName) });
  } else {
    steps.push({ edgeId: null, label: `Search reached ${origin.parent}`, locator: repoUrl(origin.parent) });
    steps.push({ edgeId: origin.edgeIds[0], label: `${origin.login} contributed to ${origin.parent}`, locator: `${repoUrl(origin.parent)}/graphs/contributors` });
    steps.push({ edgeId: origin.edgeIds[1], label: `${origin.login} owns ${fullName}`, locator: userUrl(origin.login) });
  }
  steps.push({ edgeId: null, label: `Read ${ev.path} at ${ev.sha.slice(0, 7)}`, locator: ev.url });
  return steps;
}
