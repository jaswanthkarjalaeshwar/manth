// Synthetic test fixtures. Clearly synthetic (example-* owners); used only by tests, never by the app.
import type { TransportResponse } from "../src/github/client.ts";
import { loadConfig } from "../src/core/config.ts";

const ok = (body: unknown): TransportResponse => ({ status: 200, body, headers: {} });
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

let nextId = 1000;
export function repoJson(full: string, over: Record<string, unknown> = {}) {
  return {
    id: nextId++,
    full_name: full,
    description: `${full} description`,
    default_branch: "main",
    language: "TypeScript",
    license: { spdx_id: "MIT" },
    stargazers_count: 120,
    pushed_at: new Date(Date.now() - 30 * 864e5).toISOString(),
    archived: false,
    fork: false,
    topics: [],
    ...over,
  };
}

export const SHA_A = "a".repeat(40);
export const SHA_B = "b".repeat(40);
export const SHA_C = "c".repeat(40);

export type FixtureOpts = { seedFile?: string; graphFile?: string; graphRepo?: Record<string, unknown>; seedRepo?: Record<string, unknown> };

/** Seed repo found by search -> contributor -> contributor's own repo -> source file. */
export function syntheticFixture(o: FixtureOpts = {}): Record<string, TransportResponse> {
  const seed = repoJson("example-org/agent-memory", { description: "Memory store for agents", ...o.seedRepo });
  const other = repoJson("example-org/memory-notes", { description: "Notes on memory", archived: true });
  const graph = repoJson("example-dev/recall-kit", { description: "Tiny memory recall kit for agents", stargazers_count: 4, ...o.graphRepo });
  const unrelated = repoJson("example-dev/dotfiles", { description: "my dotfiles" });
  const seedSrc = o.seedFile ?? `export class MemoryStore {\n  // agent memory with recall\n  recall(q: string) { return q; }\n}\n`.repeat(3);
  const graphSrc = o.graphFile ?? `export function recallMemory(agent: string) {\n  // memory recall for an agent\n  return agent;\n}\n`.repeat(3);
  return {
    "/search/repositories?q=memory%20recall&per_page=5": ok({ items: [seed, other] }),
    "/repos/example-org/agent-memory/contributors?per_page=3": ok([
      { id: 77, login: "example-dev", type: "User", contributions: 40 },
      { id: 78, login: "dependabot[bot]", type: "Bot", contributions: 9 },
    ]),
    "/users/example-dev/repos?type=owner&sort=pushed&per_page=30": ok([unrelated, graph]),
    "/repos/example-org/agent-memory/branches/main": ok({ commit: { sha: SHA_A } }),
    "/repos/example-dev/recall-kit/branches/main": ok({ commit: { sha: SHA_B } }),
    [`/repos/example-org/agent-memory/git/trees/${SHA_A}?recursive=1`]: ok({
      sha: SHA_A,
      tree: [
        { path: "package.json", type: "blob", size: 300 },
        { path: "src/memory.ts", type: "blob", size: seedSrc.length },
        { path: "test/memory.test.ts", type: "blob", size: 900 },
      ],
    }),
    [`/repos/example-dev/recall-kit/git/trees/${SHA_B}?recursive=1`]: ok({
      sha: SHA_B,
      tree: [{ path: "lib/recall.ts", type: "blob", size: graphSrc.length }],
    }),
    [`/repos/example-org/agent-memory/contents/src/memory.ts?ref=${SHA_A}`]: ok({ type: "file", size: seedSrc.length, encoding: "base64", content: b64(seedSrc), sha: SHA_C }),
    [`/repos/example-dev/recall-kit/contents/lib/recall.ts?ref=${SHA_B}`]: ok({ type: "file", size: graphSrc.length, encoding: "base64", content: b64(graphSrc), sha: SHA_C }),
  };
}

export const MEMORY_IDEA = "An agent that can remember things between sessions";
export const memoryReq = (id = "req_mem") => ({
  id,
  capability: "Long-term agent memory",
  keywords: ["memory", "recall", "agent"],
  constraints: [],
  priority: "must" as const,
  origin: "inferred" as const,
  status: "active" as const,
});

export const testCfg = (over: Partial<ReturnType<typeof loadConfig>["budget"]> = {}) => {
  const c = loadConfig({ MANTH_MODE: "fixture" });
  return { ...c, budget: { ...c.budget, ...over } };
};
