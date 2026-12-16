// Shared domain contracts. UI, worker, CLI and the future API/MCP all use these.
// Versioned: bump SCHEMA_VERSION on any breaking change to exported shapes.
import { z } from "zod";

export const SCHEMA_VERSION = "manth.v1";

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
export const SHA = z.string().regex(/^[0-9a-f]{40}$/, "full 40-char commit SHA required");
export const FullName = z
  .string()
  .max(140)
  .refine((v) => {
    const [o, r, ...rest] = v.split("/");
    return rest.length === 0 && !!o && !!r && OWNER.test(o) && REPO.test(r) && r !== "." && r !== "..";
  }, "expected owner/repo");
export const Login = z.string().regex(OWNER, "invalid GitHub login");
export const RepoPath = z
  .string()
  .min(1)
  .max(400)
  .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === ".." || s === "." || s === ""), "unsafe path");

export const Mode = z.enum(["fixture", "live"]);
export type Mode = z.infer<typeof Mode>;

export const Repository = z.object({
  id: z.number().int().positive(), // stable GitHub ID
  fullName: FullName,
  description: z.string().max(500).nullable(),
  defaultBranch: z.string().max(255),
  language: z.string().max(60).nullable(),
  license: z.string().max(60).nullable(), // SPDX id or null when unknown. Unknown is never permission.
  stars: z.number().int().nonnegative(),
  pushedAt: z.string().nullable(),
  createdAt: z.string().nullable().optional(),
  archived: z.boolean(),
  fork: z.boolean(),
  topics: z.array(z.string().max(60)).max(30),
});
export type Repository = z.infer<typeof Repository>;

export const Developer = z.object({ id: z.number().int().positive(), login: Login });
export type Developer = z.infer<typeof Developer>;

export const EdgeKind = z.enum(["CONTRIBUTED_TO", "OWNS", "DEPENDS_ON", "REFERENCES", "FORK_OF", "IMPLEMENTS"]);
export const NodeRef = z.string().regex(/^(repo|dev|org|pkg|cap|artifact):[A-Za-z0-9._:@/+-]{1,300}$/);
export const Edge = z.object({
  id: z.string(),
  kind: EdgeKind,
  from: NodeRef,
  to: NodeRef,
  status: z.enum(["observed", "inferred"]),
  sourceLocator: z.string().max(500), // API endpoint or artifact that supports the edge
  sourceRevision: SHA.nullable(),
  observedAt: z.string(),
  evidenceId: z.string().nullable(),
});
export type Edge = z.infer<typeof Edge>;

export const Requirement = z.object({
  id: z.string(),
  capability: z.string().min(2).max(120),
  keywords: z.array(z.string().min(2).max(40)).min(1).max(8),
  constraints: z.array(z.string().max(120)).max(10),
  priority: z.enum(["must", "should", "could"]),
  origin: z.enum(["explicit", "inferred"]),
  status: z.enum(["active", "removed"]),
  // Set when a model interpreted the idea: what the builder actually needs, and how maintainers would phrase it.
  intent: z.string().max(300).optional(),
  queries: z.array(z.string().min(2).max(80)).max(4).optional(),
});
export type Requirement = z.infer<typeof Requirement>;

export const SourceKind = z.enum(["code", "test", "docs", "manifest"]);
export const Evidence = z.object({
  id: z.string(),
  repoId: z.number().int().positive(),
  repoFullName: FullName,
  sha: SHA,
  path: RepoPath,
  symbol: z.string().max(200).nullable(),
  lineStart: z.number().int().positive().nullable(),
  lineEnd: z.number().int().positive().nullable(),
  sourceKind: SourceKind,
  url: z.string().url(), // commit-pinned github.com blob URL, built by host only
  observedAt: z.string(),
  excerpt: z.string().max(1200),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  claim: z.string().max(300),
  limitations: z.array(z.string().max(200)).max(6),
  verified: z.boolean(), // set only by host after resolving SHA/path and matching excerpt
});
export type Evidence = z.infer<typeof Evidence>;

export const RunStatus = z.enum(["queued", "running", "partial", "completed", "failed", "cancelled"]);
export type RunStatus = z.infer<typeof RunStatus>;

export const EventKind = z.enum([
  "run_started",
  "requirements_set",
  "search",
  "repo_read",
  "contributors_read",
  "projects_read",
  "tree_read",
  "source_read",
  "dependencies_read",
  "edge_followed",
  "evidence_recorded",
  "tool_rejected",
  "interpreted",
  "shortlisted",
  "judged",
  "budget_exhausted",
  "model_stopped",
  "ranking",
  "run_finished",
  "run_failed",
  "run_cancelled",
]);
export const RunEvent = z.object({
  runId: z.string(),
  seq: z.number().int().nonnegative(), // monotonic per run
  at: z.string(),
  kind: EventKind,
  summary: z.string().max(240), // observable fact, never model reasoning
  edgeIds: z.array(z.string()).max(20),
  evidenceIds: z.array(z.string()).max(20),
  usage: z.object({ githubRequests: z.number().int(), modelCalls: z.number().int() }).nullable(),
});
export type RunEvent = z.infer<typeof RunEvent>;

export const UseMode = z.enum(["install", "study", "adapt", "build"]);
export const LineageStep = z.object({
  edgeId: z.string().nullable(),
  label: z.string().max(200),
  locator: z.string().max(500), // https URL on github.com only
});
export const Recommendation = z.object({
  id: z.string(),
  requirementId: z.string(),
  repoId: z.number().int().positive(),
  repoFullName: FullName,
  claim: z.string().max(300),
  evidenceIds: z.array(z.string()).min(1),
  lineage: z.array(LineageStep).min(1),
  discoveredVia: z.enum(["search", "graph", "trend"]),
  license: z.string().nullable(),
  useMode: UseMode,
  caveats: z.array(z.string().max(200)).max(8),
  verification: z.enum(["source-verified", "docs-only"]),
  rationale: z.string().max(400),
  rank: z.number().int().positive(),
  // Present when a model judged fit against the builder's intent. A judgment, not verification.
  fit: z.enum(["strong", "partial"]).optional(),
  fitReason: z.string().max(300).optional(),
  // Plain-language explanation for non-technical readers (model-written when available).
  plain: z.string().max(400).optional(),
  decision: z.enum(["none", "saved", "rejected"]),
});
export type Recommendation = z.infer<typeof Recommendation>;

export const IdeaInput = z.object({
  idea: z.string().trim().min(8, "Describe the idea in a sentence or two.").max(1200),
  constraints: z
    .object({
      language: z.string().trim().max(40).optional(),
      license: z.enum(["any", "permissive"]).default("any"),
      excludeArchived: z.boolean().default(true),
    })
    .default({ license: "any", excludeArchived: true }),
});
export type IdeaInput = z.infer<typeof IdeaInput>;

export const Run = z.object({
  id: z.string(),
  idea: z.string(),
  constraints: IdeaInput.shape.constraints,
  mode: Mode,
  status: RunStatus,
  createdAt: z.string(),
  updatedAt: z.string(),
  error: z.string().nullable(),
  usage: z.object({
    githubRequests: z.number().int(),
    modelCalls: z.number().int(),
    estimatedModelTokens: z.number().int(),
    reportedModelTokens: z.number().int().nullable(),
  }),
  strategy: z.string(),
});
export type Run = z.infer<typeof Run>;

export const ExportDoc = z.object({
  schema: z.literal(SCHEMA_VERSION),
  generatedAt: z.string(),
  mode: Mode,
  run: Run,
  requirements: z.array(Requirement),
  recommendations: z.array(Recommendation),
  evidence: z.array(Evidence),
  uncovered: z.array(z.object({ requirementId: z.string(), capability: z.string(), reason: z.string() })),
  notice: z.string(),
});
export type ExportDoc = z.infer<typeof ExportDoc>;

export const PERMISSIVE = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Unlicense", "Zlib"]);
