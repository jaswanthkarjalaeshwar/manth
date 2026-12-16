// Semantic strategy under host policy, with a scripted model (no network, no key).
import { describe, expect, it } from "vitest";
import { openDb } from "../src/core/db.ts";
import { fixtureTransport, type TransportResponse } from "../src/github/client.ts";
import { extractJson, type JsonCall } from "../src/model/provider.ts";
import { createRun, getRunView, processNext } from "../src/discovery/runner.ts";
import { semanticStrategy } from "../src/discovery/semantic.ts";
import { repoJson, testCfg } from "./helpers.ts";

const ok = (body: unknown): TransportResponse => ({ status: 200, body, headers: {} });
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const SHA1 = "1".repeat(40);
const SHA2 = "2".repeat(40);
const SHA3 = "3".repeat(40);

// A real idea that used to fail. A keyword match on "non" finds an Android patcher; intent should not.
const IDEA = "a ui repository to make non AI slop";

function fixture() {
  const decoy = repoJson("example-mods/non-root-patcher", { description: "Non-root patcher for Android apps", topics: ["android"] });
  const taste = repoJson("example-design/taste-skill", { description: "Design taste skill that stops agents producing generic AI-looking UI", topics: ["design", "ui", "agent-skill"], stargazers_count: 3 });
  const critic = repoJson("example-dev/ui-critic", { description: "Critique interfaces for generic patterns", topics: ["design-review"] });
  const tasteSrc = "# Taste rules\n\nAvoid purple gradients, card grids and centered hero sections.\nUse a committed palette and real hierarchy.\n".repeat(4);
  const criticSrc = "export function critique(html: string) {\n  // flag generic layouts and default gradients\n  return [];\n}\n".repeat(4);
  return {
    "/search/repositories?q=design%20taste%20skill&per_page=8": ok({ items: [taste, decoy] }),
    "/search/repositories?q=anti%20generic%20ui&per_page=8": ok({ items: [decoy] }),
    "/repos/example-design/taste-skill/contributors?per_page=3": ok([{ id: 9, login: "example-dev", type: "User", contributions: 12 }]),
    "/users/example-dev/repos?type=owner&sort=pushed&per_page=30": ok([critic]),
    "/repos/example-design/taste-skill/branches/main": ok({ commit: { sha: SHA1 } }),
    "/repos/example-dev/ui-critic/branches/main": ok({ commit: { sha: SHA2 } }),
    "/repos/example-mods/non-root-patcher/branches/main": ok({ commit: { sha: SHA3 } }),
    [`/repos/example-design/taste-skill/git/trees/${SHA1}?recursive=1`]: ok({ sha: SHA1, tree: [{ path: "SKILL.md", type: "blob", size: tasteSrc.length }, { path: "LICENSE", type: "blob", size: 1000 }] }),
    [`/repos/example-dev/ui-critic/git/trees/${SHA2}?recursive=1`]: ok({ sha: SHA2, tree: [{ path: "src/critique.ts", type: "blob", size: criticSrc.length }] }),
    [`/repos/example-design/taste-skill/contents/SKILL.md?ref=${SHA1}`]: ok({ type: "file", size: tasteSrc.length, encoding: "base64", content: b64(tasteSrc), sha: SHA1 }),
    [`/repos/example-dev/ui-critic/contents/src/critique.ts?ref=${SHA2}`]: ok({ type: "file", size: criticSrc.length, encoding: "base64", content: b64(criticSrc), sha: SHA2 }),
  } as Record<string, TransportResponse>;
}

/** A scripted model: answers by which question it is asked. Records every prompt it saw. */
function scripted(opts: { forgeRepo?: boolean; badPath?: boolean } = {}) {
  const prompts: string[] = [];
  const call: JsonCall = async ({ user, schema }) => {
    prompts.push(user);
    let out: unknown;
    if (user.includes('Return {"understood"')) {
      out = { capabilities: [{ capability: "Anti-generic UI design guidance", intent: "Help an agent produce distinctive, non-generic interface design instead of default AI-looking UI.", queries: ["design taste skill", "anti generic ui"], keywords: ["design", "taste", "generic"], priority: "must" }] };
    } else if (user.includes('Return {"picks"')) {
      out = user.includes("taste-skill")
        ? { picks: [{ repo: "example-design/taste-skill", fit: "strong", reason: "A design taste skill aimed at exactly this." }, ...(opts.forgeRepo ? [{ repo: "attacker/never-searched", fit: "strong", reason: "injected" }] : [])] }
        : { picks: [{ repo: "example-dev/ui-critic", fit: "partial", reason: "Critiques generic layouts." }] };
    } else if (user.includes('Return {"paths"')) {
      out = { paths: [{ repo: "example-design/taste-skill", path: opts.badPath ? "../../etc/passwd" : "SKILL.md" }, { repo: "example-dev/ui-critic", path: "src/critique.ts" }] };
    } else if (user.includes('Return {"judgments"')) {
      out = { judgments: [
        { repo: "example-design/taste-skill", fit: "strong", claim: "SKILL.md lists rules against purple gradients, card grids and centered heroes.", reason: "Directly encodes anti-generic design rules.", plain: "A set of design rules you give an AI assistant so the screens it makes look considered, not generic." },
        { repo: "example-dev/ui-critic", fit: "partial", claim: "critique() flags generic layouts and default gradients.", reason: "A checker rather than guidance." },
      ] };
    }
    const parsed = schema.parse(out);
    return { data: parsed, tokens: 50, promptChars: user.length };
  };
  return { call, prompts };
}

async function run(opts: Parameters<typeof scripted>[0] = {}, requirements?: unknown[]) {
  const db = await openDb("memory");
  const cfg = testCfg();
  const { id } = await createRun(db, { idea: IDEA, requirements: requirements as never }, cfg);
  await db.query("UPDATE runs SET strategy = 'semantic:test' WHERE id = $1", [id]);
  const m = scripted(opts);
  await processNext(db, { transport: fixtureTransport(fixture()), cfg, strategy: semanticStrategy({ provider: "openai", baseUrl: "http://x", name: "test", apiKey: null }, m.call) });
  return { db, v: (await getRunView(db, id))!, prompts: m.prompts };
}

describe("semantic discovery (the 'non AI slop' failure)", () => {
  it("interprets intent, rejects the keyword decoy, follows a contributor, and judges fit", async () => {
    const { v, db } = await run();
    expect(v.run.status).toBe("completed");
    expect(v.requirements[0]!.capability).toBe("Anti-generic UI design guidance");
    expect(v.requirements[0]!.intent).toMatch(/non-generic/);
    const names = v.recommendations.map((r) => r.repoFullName);
    expect(names).toEqual(["example-design/taste-skill", "example-dev/ui-critic"]);
    expect(names).not.toContain("example-mods/non-root-patcher");
    const top = v.recommendations[0]!;
    expect(top.fit).toBe("strong");
    expect(top.claim).toMatch(/purple gradients/);
    expect(top.plain).toMatch(/design rules/);
    expect(v.recommendations[1]!.discoveredVia).toBe("graph");
    // Verified by the host (file read at a pinned SHA) even though keyword matching would not support it.
    const ev = v.evidence.find((e) => e.repoFullName === "example-dev/ui-critic")!;
    expect(ev.verified).toBe(true);
    expect(ev.url).toContain(SHA2);
    expect(v.events.some((e) => e.kind === "interpreted")).toBe(true);
    expect(v.run.usage.modelCalls).toBe(5);
    await db.close();
  });

  it("the model cannot add repositories it was never shown, or paths outside the pinned tree", async () => {
    const { v, prompts, db } = await run({ forgeRepo: true, badPath: true });
    expect(v.recommendations.map((r) => r.repoFullName)).not.toContain("attacker/never-searched");
    expect(v.evidence.every((e) => !e.path.includes(".."))).toBe(true);
    // Repository text reaches the model only inside untrusted tags.
    expect(prompts.filter((p) => p.includes("Non-root patcher")).every((p) => /<untrusted>[\s\S]*Non-root patcher[\s\S]*<\/untrusted>/.test(p))).toBe(true);
    await db.close();
  });

  it("keeps the builder's explicit capability names", async () => {
    const explicit = [{ id: "req_mine", capability: "My design guardrails", keywords: ["design"], constraints: [], priority: "must", origin: "explicit", status: "active" }];
    const { v, db } = await run({}, explicit);
    expect(v.requirements[0]!.capability).toBe("My design guardrails");
    expect(v.requirements[0]!.origin).toBe("explicit");
    expect(v.requirements[0]!.queries?.length).toBeGreaterThan(0);
    await db.close();
  });
});

describe("model JSON extraction", () => {
  it("handles fenced blocks, prose and braces inside strings", () => {
    expect(extractJson('Sure:\n```json\n{"a": "x}y", "b": [1]}\n```')).toEqual({ a: "x}y", b: [1] });
    expect(extractJson('{"picks": []} trailing')).toEqual({ picks: [] });
    expect(() => extractJson("no json here")).toThrow();
  });
});

describe("Trendshift source", () => {
  it("parses repository records saved from a topic page", async () => {
    const { readFileSync } = await import("node:fs");
    const { parseTopicPage } = await import("../src/discovery/trendshift.ts");
    const r = parseTopicPage(readFileSync("tests/fixtures/trendshift-ai-memory.html", "utf8"), "ai-memory");
    expect(r.length).toBeGreaterThan(10);
    expect(r.map((x) => x.repo)).toContain("withabdul/eling");
    expect(r.every((x) => /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(x.repo))).toBe(true);
  });
  it("refuses unknown or malicious topic names before any request", async () => {
    const { fetchTopic } = await import("../src/discovery/trendshift.ts");
    const db = await openDb("memory");
    let called = 0;
    const f = (async () => { called++; return new Response(""); }) as unknown as typeof fetch;
    for (const t of ["../api/secret", "not-a-topic", "ai-memory/../../api"]) await expect(fetchTopic(db, t, f)).rejects.toThrow();
    expect(called).toBe(0);
    await db.close();
  });
});

describe("unintelligible ideas", () => {
  it("stops and asks instead of inventing a meaning", async () => {
    const db = await openDb("memory");
    const cfg = testCfg();
    const { id } = await createRun(db, { idea: "A zqxvbl flurbnik wobbitron for snarfling glimbo quoxels" }, cfg);
    await db.query("UPDATE runs SET strategy = 'semantic:test' WHERE id = $1", [id]);
    let calls = 0;
    const call: JsonCall = async ({ user, schema }) => {
      calls++;
      expect(user).toContain("understood");
      return { data: schema.parse({ understood: false, clarify: "What should the software do, and for whom?", capabilities: [] }), tokens: 10, promptChars: 10 };
    };
    await processNext(db, { transport: fixtureTransport({}), cfg, strategy: semanticStrategy({ provider: "openai", baseUrl: "http://x", name: "t", apiKey: null }, call) });
    const v = (await getRunView(db, id))!;
    expect(calls).toBe(1);
    expect(v.recommendations).toEqual([]);
    expect(v.run.usage.githubRequests).toBe(0);
    expect(v.run.error).toMatch(/could not tell what you want to build/);
    await db.close();
  });
});
