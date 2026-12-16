// The policy broker. Every tool call from a strategy (deterministic or model-directed) goes through here.
// The broker, not the model, owns: argument validation, budget, cancellation, the audit event log,
// SHA resolution, evidence verification and lineage. Tool output is compact and treated as untrusted data.
import { z } from "zod";
import type { Evidence, Repository, Requirement, RunEvent } from "../core/contracts.ts";
import { EventKind } from "../core/contracts.ts";
import type { Db } from "../core/db.ts";
import { MAX_EXCERPT_CHARS, classifyPath, cleanText, newId, pinnedBlobUrl, redact, repoUrl, sha256, userUrl } from "../core/safety.ts";
import { GitHubClient, GitHubError } from "../github/client.ts";
import { addEdge, ref, upsertDeveloper, upsertRepo } from "../graph/store.ts";
import { fetchTopic, type TrendRepo } from "./trendshift.ts";

export class StopRun extends Error {
  reason: "cancelled" | "budget" | "time" | "quota";
  constructor(reason: "cancelled" | "budget" | "time" | "quota") {
    super(reason);
    this.reason = reason;
  }
}

export type Origin =
  | { via: "search"; query: string; eventSeq: number }
  | { via: "trend"; topic: string; eventSeq: number }
  | { via: "graph"; parent: string; login: string; edgeIds: [string, string]; eventSeq: number };

const Repo = z.string().min(3).max(140);
export const TOOL_SCHEMAS = {
  search_repos: z.object({ query: z.string().min(2).max(100), requirement_id: z.string().max(60), limit: z.number().int().min(1).max(8).default(5), rising: z.boolean().optional() }),
  get_repo: z.object({ repo: Repo }),
  get_public_contributors: z.object({ repo: Repo, limit: z.number().int().min(1).max(5).default(3) }),
  get_public_projects: z.object({ login: z.string().min(1).max(39), limit: z.number().int().min(1).max(30).default(15) }),
  get_file_tree: z.object({ repo: Repo, contains: z.string().max(40).optional() }),
  read_source_artifact: z.object({ repo: Repo, path: z.string().min(1).max(400), requirement_id: z.string().max(60), claim: z.string().min(8).max(300).optional() }),
  get_budget: z.object({}),
  finish: z.object({ note: z.string().max(300).optional() }),
} as const;
export type ToolName = keyof typeof TOOL_SCHEMAS;

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  search_repos: "Search public GitHub repositories by keywords for one requirement. Returns compact repository records.",
  get_repo: "Read metadata for a repository already discovered in this run.",
  get_public_contributors: "List top public contributors of a discovered repository. Follows a CONTRIBUTED_TO relationship.",
  get_public_projects: "List public repositories owned by a contributor found in this run. Follows an OWNS relationship.",
  get_file_tree: "List file paths at the pinned default-branch commit of a discovered repository. Optional substring filter.",
  read_source_artifact: "Read one file at the pinned commit and record evidence that it implements a requirement. State a specific, checkable claim.",
  get_budget: "Report remaining GitHub requests, model calls and seconds.",
  finish: "Stop discovery. The host will rank verified evidence.",
};

export type BrokerOptions = {
  runId: string;
  db: Db;
  gh: GitHubClient;
  requirements: Requirement[];
  language?: string;
  budget: { githubRequests: number; modelCalls: number; seconds: number };
  isCancelled: () => Promise<boolean>;
  now?: () => number;
  /** When true (no model), evidence counts as supporting only if requirement keywords appear in the file. */
  lexicalGate?: boolean;
};

export type Judgment = { fit: "strong" | "partial" | "none"; reason: string; claim: string; plain?: string };

export class Broker {
  seq = 0;
  modelCalls = 0;
  reportedTokens: number | null = null;
  estimatedTokens = 0;
  readonly repos = new Map<string, Repository>();
  readonly origins = new Map<string, Origin>();
  readonly shas = new Map<string, string>();
  readonly trees = new Map<string, { path: string; size: number }[]>();
  readonly evidence: (Evidence & { requirementId: string })[] = [];
  readonly logins = new Map<string, { id: number; fromRepo: string; edgeId: string }>();
  /** Model judgments of fit, keyed by `${requirementId}|${repoFullName}`. Advisory; never alters verification. */
  readonly judgments = new Map<string, Judgment>();
  /** Steps that failed without stopping the run (for example one model call). The run ends partial. */
  readonly degraded: string[] = [];
  /** A message for the builder that is not an error, e.g. the idea could not be understood. */
  notice: string | null = null;
  private started: number;
  private finished = false;
  readonly source: "fixture" | "live";

  private o: BrokerOptions;
  constructor(o: BrokerOptions) {
    this.o = o;
    this.started = (o.now ?? Date.now)();
    this.source = o.gh.kind;
  }

  get isFinished() {
    return this.finished;
  }

  get requirements() {
    return this.o.requirements;
  }

  private trendReads = 0;
  /** Trending repositories for a Trendshift topic (public page, cached hourly; at most 6 reads per run). */
  async trendingTopic(topic: string, requirementId: string): Promise<TrendRepo[]> {
    const req = this.requirement(requirementId);
    if (this.trendReads >= 6) return [];
    this.trendReads++;
    await this.guard();
    try {
      const list = await fetchTopic(this.o.db, topic);
      await this.emit("search", `Read Trendshift topic "${topic}" for ${req.capability}: ${list.length} trending repositories`);
      return list;
    } catch (e) {
      await this.emit("tool_rejected", `Trendshift topic "${topic}" unavailable: ${cleanText((e as Error).message, 120)}`);
      return [];
    }
  }

  /** Re-read a trending repository from GitHub before it can be inspected or recommended. */
  async adoptTrending(fullName: string, topic: string) {
    if (this.repos.has(fullName)) return this.repos.get(fullName)!;
    await this.guard();
    try {
      const repo = await this.o.gh.getRepo(fullName);
      const ev = await this.emit("repo_read", `Verified trending ${repo.fullName} on GitHub`);
      await this.remember(repo, { via: "trend", topic, eventSeq: ev.seq });
      return repo;
    } catch (e) {
      if (e instanceof GitHubError && (e.code === "budget" || e.code === "quota")) throw new StopRun(e.code === "quota" ? "quota" : "budget");
      await this.emit("tool_rejected", `Could not verify trending ${cleanText(fullName, 100)} on GitHub`);
      return null;
    }
  }

  /** Replace requirements (after model interpretation) and persist them for the run. */
  async setRequirements(reqs: Requirement[]) {
    this.o.requirements = reqs;
    await this.o.db.query("DELETE FROM requirements WHERE run_id = $1", [this.o.runId]);
    let i = 0;
    for (const r of reqs) await this.o.db.query("INSERT INTO requirements (id, run_id, position, data) VALUES ($1,$2,$3,$4)", [r.id, this.o.runId, i++, JSON.stringify(r)]);
  }

  /** Record a model judgment and, when it carries a claim, attach it to that repo's evidence for the requirement. */
  async judge(requirementId: string, repo: string, j: Judgment) {
    this.judgments.set(`${requirementId}|${repo}`, j);
    for (const ev of this.evidence) {
      if (ev.requirementId !== requirementId || ev.repoFullName !== repo || !j.claim) continue;
      ev.claim = cleanText(j.claim, 300);
      await this.o.db.query("UPDATE evidence SET data = jsonb_set(data, '{claim}', to_jsonb($2::text)) WHERE id = $1", [ev.id, ev.claim]);
    }
  }

  async emit(kind: z.infer<typeof EventKind>, summary: string, extra: { edgeIds?: string[]; evidenceIds?: string[] } = {}) {
    const ev: RunEvent = {
      runId: this.o.runId,
      seq: this.seq++,
      at: new Date().toISOString(),
      kind,
      summary: cleanText(summary, 240),
      edgeIds: extra.edgeIds ?? [],
      evidenceIds: extra.evidenceIds ?? [],
      usage: { githubRequests: this.o.gh.usage.requests, modelCalls: this.modelCalls },
    };
    await this.o.db.query("INSERT INTO run_events (run_id, seq, data) VALUES ($1,$2,$3)", [ev.runId, ev.seq, JSON.stringify(ev)]);
    return ev;
  }

  budgetState() {
    const elapsed = ((this.o.now ?? Date.now)() - this.started) / 1000;
    return {
      githubRequestsLeft: Math.max(0, this.o.budget.githubRequests - this.o.gh.usage.requests),
      modelCallsLeft: Math.max(0, this.o.budget.modelCalls - this.modelCalls),
      secondsLeft: Math.max(0, Math.round(this.o.budget.seconds - elapsed)),
    };
  }

  /** Checked before every tool call and model call. */
  async guard() {
    if (await this.o.isCancelled()) throw new StopRun("cancelled");
    const b = this.budgetState();
    if (b.secondsLeft <= 0) throw new StopRun("time");
    if (b.githubRequestsLeft <= 0) throw new StopRun("budget");
  }

  countModelCall(estimatedTokens: number, reported: number | null) {
    this.modelCalls++;
    this.estimatedTokens += estimatedTokens;
    if (reported !== null) this.reportedTokens = (this.reportedTokens ?? 0) + reported;
    if (this.modelCalls > this.o.budget.modelCalls) throw new StopRun("budget");
  }

  private requirement(id: string) {
    const r = this.o.requirements.find((q) => q.id === id && q.status === "active");
    if (!r) throw new GitHubError("rejected", `Unknown requirement_id ${id}`);
    return r;
  }

  private known(repo: string) {
    const r = [...this.repos.values()].find((x) => x.fullName.toLowerCase() === repo.toLowerCase());
    if (!r) throw new GitHubError("rejected", `Repository ${repo} has not been discovered in this run. Find it through search or a relationship first.`);
    return r;
  }

  private async remember(repo: Repository, origin: Origin | null) {
    const key = repo.fullName;
    if (!this.repos.has(key)) {
      this.repos.set(key, repo);
      await upsertRepo(this.o.db, repo, this.source);
    }
    if (origin && !this.origins.has(key)) this.origins.set(key, origin);
  }

  private compactRepo(r: Repository) {
    return {
      repo: r.fullName,
      description: r.description ? cleanText(r.description, 160) : null,
      language: r.language,
      license: r.license ?? "unknown",
      stars: r.stars,
      pushed: r.pushedAt?.slice(0, 10) ?? null,
      archived: r.archived,
      topics: r.topics.slice(0, 6),
    };
  }

  private async pinnedSha(repo: Repository) {
    let sha = this.shas.get(repo.fullName);
    if (!sha) {
      sha = await this.o.gh.getHeadSha(repo.fullName, repo.defaultBranch);
      this.shas.set(repo.fullName, sha);
    }
    return sha;
  }

  /** Validate, guard, execute, audit. Returns compact JSON-safe data or an error object; never throws tool errors to the model. */
  async call(name: string, rawArgs: unknown): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
    if (this.finished) return { ok: false, error: "Run already finished." };
    if (!(name in TOOL_SCHEMAS)) {
      await this.emit("tool_rejected", `Rejected unknown tool ${cleanText(String(name), 40)}`);
      return { ok: false, error: `Unknown tool ${name}` };
    }
    const tool = name as ToolName;
    const parsed = TOOL_SCHEMAS[tool].safeParse(rawArgs ?? {});
    if (!parsed.success) {
      await this.emit("tool_rejected", `Rejected ${tool}: invalid arguments`);
      return { ok: false, error: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
    }
    await this.guard();
    try {
      return { ok: true, data: await this.exec(tool, parsed.data as never) };
    } catch (e) {
      if (e instanceof StopRun) throw e;
      if (e instanceof GitHubError) {
        if (e.code === "budget") throw new StopRun("budget");
        if (e.code === "quota") throw new StopRun("quota");
        await this.emit("tool_rejected", `${tool} failed: ${e.message}`);
        return { ok: false, error: e.message };
      }
      if (e instanceof z.ZodError) {
        await this.emit("tool_rejected", `${tool} rejected an invalid identifier`);
        return { ok: false, error: "Invalid identifier" };
      }
      throw e;
    }
  }

  private async exec(tool: ToolName, a: any): Promise<unknown> {
    switch (tool) {
      case "search_repos": {
        const req = this.requirement(a.requirement_id);
        const risingSince = a.rising ? new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10) : undefined;
        const repos = await this.o.gh.searchRepos(a.query, { language: this.o.language, limit: a.limit, risingSince });
        const ev = await this.emit("search", `${a.rising ? "Searched rising projects" : "Searched"} "${a.query}" for ${req.capability}: ${repos.length} repositories`);
        for (const r of repos) await this.remember(r, { via: "search", query: a.query, eventSeq: ev.seq });
        return repos.map((r) => this.compactRepo(r));
      }
      case "get_repo": {
        const known = this.known(a.repo);
        const r = await this.o.gh.getRepo(known.fullName);
        this.repos.set(r.fullName, r);
        await upsertRepo(this.o.db, r, this.source);
        await this.emit("repo_read", `Read metadata for ${r.fullName}`);
        return this.compactRepo(r);
      }
      case "get_public_contributors": {
        const repo = this.known(a.repo);
        const devs = await this.o.gh.getContributors(repo.fullName, a.limit);
        const edgeIds: string[] = [];
        for (const d of devs) {
          await upsertDeveloper(this.o.db, d, this.source);
          const e = await addEdge(
            this.o.db,
            { kind: "CONTRIBUTED_TO", from: ref.dev(d.id), to: ref.repo(repo.id), status: "observed", sourceLocator: `${repoUrl(repo.fullName)}/graphs/contributors`, sourceRevision: null, evidenceId: null },
            this.source,
          );
          edgeIds.push(e.id);
          if (!this.logins.has(d.login.toLowerCase())) this.logins.set(d.login.toLowerCase(), { id: d.id, fromRepo: repo.fullName, edgeId: e.id });
        }
        await this.emit("contributors_read", `Found ${devs.length} public contributors to ${repo.fullName}`, { edgeIds });
        return devs.map((d) => ({ login: d.login, contributions: d.contributions }));
      }
      case "get_public_projects": {
        const who = this.logins.get(String(a.login).toLowerCase());
        if (!who) throw new GitHubError("rejected", `Contributor ${a.login} has not been found in this run.`);
        const repos = await this.o.gh.getUserRepos(a.login, a.limit);
        const edgeIds: string[] = [];
        const ev = await this.emit("projects_read", `Listed ${repos.length} public projects owned by ${a.login}`);
        for (const r of repos) {
          const e = await addEdge(
            this.o.db,
            { kind: "OWNS", from: ref.dev(who.id), to: ref.repo(r.id), status: "observed", sourceLocator: userUrl(a.login), sourceRevision: null, evidenceId: null },
            this.source,
          );
          edgeIds.push(e.id);
          if (r.fullName.toLowerCase() === who.fromRepo.toLowerCase()) continue;
          await this.remember(r, { via: "graph", parent: who.fromRepo, login: a.login, edgeIds: [who.edgeId, e.id], eventSeq: ev.seq });
        }
        await this.emit("edge_followed", `Followed ${a.login} from ${who.fromRepo} to their own projects`, { edgeIds: [who.edgeId, ...edgeIds.slice(0, 19)] });
        return repos.filter((r) => !r.fork).map((r) => this.compactRepo(r));
      }
      case "get_file_tree": {
        const repo = this.known(a.repo);
        const sha = await this.pinnedSha(repo);
        let tree = this.trees.get(repo.fullName);
        if (!tree) {
          const t = await this.o.gh.getTree(repo.fullName, sha);
          tree = t.paths;
          this.trees.set(repo.fullName, tree);
        }
        await this.emit("tree_read", `Listed ${tree.length} files in ${repo.fullName} at ${sha.slice(0, 7)}`);
        const filter = a.contains?.toLowerCase();
        const paths = tree.filter((p) => !filter || p.path.toLowerCase().includes(filter)).slice(0, 60);
        return { sha, files: paths.map((p) => p.path), total: tree.length };
      }
      case "read_source_artifact":
        return this.readArtifact(a);
      case "get_budget":
        return this.budgetState();
      case "finish":
        this.finished = true;
        await this.emit("model_stopped", "Strategy finished discovery");
        return { finished: true };
    }
  }

  private async readArtifact(a: { repo: string; path: string; requirement_id: string; claim?: string }) {
    const req = this.requirement(a.requirement_id);
    const repo = this.known(a.repo);
    const sha = await this.pinnedSha(repo);
    const tree = this.trees.get(repo.fullName);
    if (tree && !tree.some((p) => p.path === a.path)) throw new GitHubError("rejected", `Path ${a.path} is not in the pinned tree of ${repo.fullName}`);
    const { text } = await this.o.gh.readFile(repo.fullName, sha, a.path);
    const lines = text.split("\n");
    const kws = req.keywords.map((k) => k.toLowerCase());
    // Choose the 24-line window with the most requirement keyword hits.
    let best = { start: 0, hits: -1 };
    for (let i = 0; i < lines.length; i += 6) {
      const win = lines.slice(i, i + 24).join("\n").toLowerCase();
      const hits = kws.reduce((n, k) => n + (win.split(k).length - 1), 0);
      if (hits > best.hits) best = { start: i, hits };
    }
    const end = Math.min(lines.length, best.start + 24);
    const excerpt = redact(cleanText(lines.slice(best.start, end).join("\n"), MAX_EXCERPT_CHARS));
    const lower = text.toLowerCase();
    const matched = kws.filter((k) => lower.includes(k));
    const kind = classifyPath(a.path);
    const symbolMatch = excerpt.match(/(?:export\s+)?(?:async\s+)?(?:function|class|def|struct|interface|fn|func|type)\s+([A-Za-z_][A-Za-z0-9_]*)/);
    const limitations = ["Read statically; not executed."];
    if (kind === "docs") limitations.push("Documentation claim, not source code.");
    if (kind === "test") limitations.push("Test file exists; tests were not run.");
    const gate = this.o.lexicalGate ?? true;
    if (!matched.length) limitations.push(gate ? "None of the requirement keywords appear in this file." : "Requirement keywords do not appear in this file; fit was judged by the model.");
    const ev: Evidence & { requirementId: string } = {
      id: newId("ev"),
      repoId: repo.id,
      repoFullName: repo.fullName,
      sha,
      path: a.path,
      symbol: symbolMatch?.[1] ?? null,
      lineStart: best.start + 1,
      lineEnd: end,
      sourceKind: kind,
      url: pinnedBlobUrl(repo.fullName, sha, a.path, [best.start + 1, end]),
      observedAt: new Date().toISOString(),
      excerpt,
      contentHash: sha256(text),
      // A strategy may state a claim; otherwise the host states only what it observed.
      claim: cleanText(
        a.claim ??
          (matched.length
            ? `${symbolMatch?.[1] ? `Defines ${symbolMatch[1]} in ${a.path}` : a.path}; the file refers to ${matched.map((m) => `"${m}"`).join(", ")}.`
            : `${a.path} does not mention ${req.keywords.map((k) => `"${k}"`).join(", ")}.`),
        300,
      ),
      limitations,
      // Host-assigned: the file was read at a resolved SHA. Without a model, lexical support is also required.
      verified: gate ? matched.length > 0 : true,
      requirementId: req.id,
    };
    this.evidence.push(ev);
    const { requirementId: _r, ...data } = ev;
    await this.o.db.query("INSERT INTO evidence (id, run_id, data, verified) VALUES ($1,$2,$3,$4)", [ev.id, this.o.runId, JSON.stringify({ ...data, requirementId: req.id }), ev.verified]);
    const edge = ev.verified
      ? await addEdge(
          this.o.db,
          { kind: "IMPLEMENTS", from: ref.repo(repo.id), to: ref.cap(req.id), status: "inferred", sourceLocator: ev.url, sourceRevision: sha, evidenceId: ev.id },
          this.source,
        )
      : null;
    await this.emit("source_read", `Inspected ${a.path} in ${repo.fullName}${ev.verified ? "" : " (no supporting match)"}`, {
      evidenceIds: [ev.id],
      edgeIds: edge ? [edge.id] : [],
    });
    return { evidence_id: ev.id, verified: ev.verified, matched_keywords: matched, symbol: ev.symbol, excerpt: excerpt.slice(0, 600) };
  }
}
