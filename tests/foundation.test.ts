import { describe, expect, it } from "vitest";
import { FullName, IdeaInput, RepoPath, Requirement } from "../src/core/contracts.ts";
import { ConfigError, describeConfig, loadConfig } from "../src/core/config.ts";
import { openDb } from "../src/core/db.ts";
import { classifyPath, cleanText, isSafeExternalUrl, pinnedBlobUrl, redact } from "../src/core/safety.ts";
import { addEdge, countGraph, getEdges, ref } from "../src/graph/store.ts";
import { extractRequirements, explicitRequirement } from "../src/discovery/requirements.ts";

describe("contracts", () => {
  it("accepts real repository names and rejects traversal or extra segments", () => {
    expect(FullName.safeParse("mudler/LocalRecall").success).toBe(true);
    for (const bad of ["../etc", "a/b/c", "a/..", "-bad/x", "a b/c", "owner/", "/repo", "a/b?x=1"]) expect(FullName.safeParse(bad).success, bad).toBe(false);
  });
  it("rejects unsafe repository paths", () => {
    expect(RepoPath.safeParse("src/memory.ts").success).toBe(true);
    for (const bad of ["../x", "/abs", "a//b", "a\\b", "a/./b", ""]) expect(RepoPath.safeParse(bad).success, bad).toBe(false);
  });
  it("validates idea input size and defaults constraints", () => {
    expect(IdeaInput.safeParse({ idea: "short" }).success).toBe(false);
    expect(IdeaInput.safeParse({ idea: "x".repeat(1300) }).success).toBe(false);
    const p = IdeaInput.parse({ idea: "A memory layer for agents" });
    expect(p.constraints).toEqual({ license: "any", excludeArchived: true });
  });
});

describe("config", () => {
  it("defaults to fixture mode with no credentials", () => {
    const c = loadConfig({});
    expect(c.mode).toBe("fixture");
    expect(c.github.token).toBeNull();
  });
  it("live mode refuses missing configuration and names what is missing", () => {
    expect(() => loadConfig({ MANTH_MODE: "live" })).toThrow(ConfigError);
    try {
      loadConfig({ MANTH_MODE: "live" });
    } catch (e) {
      expect((e as ConfigError).missing).toEqual(["GITHUB_TOKEN", "MODEL_BASE_URL", "MODEL_NAME"]);
    }
  });
  it("live deterministic strategy needs no model; anonymous GitHub is explicit", () => {
    const c = loadConfig({ MANTH_MODE: "live", GITHUB_TOKEN: "anonymous", MANTH_STRATEGY: "deterministic" });
    expect(c.github).toEqual({ token: null, anonymous: true });
    expect(c.model).toBeNull();
  });
  it("public description never contains secrets", () => {
    const d = describeConfig({ MANTH_MODE: "live", GITHUB_TOKEN: "ghp_" + "x".repeat(36), MODEL_BASE_URL: "http://127.0.0.1:11434/v1", MODEL_NAME: "m", MODEL_API_KEY: "sk-secretsecretsecretsecret" });
    expect(JSON.stringify(d)).not.toMatch(/ghp_|sk-secret/);
  });
  it("caps budgets", () => {
    expect(loadConfig({ MANTH_MAX_GITHUB_REQUESTS: "99999" }).budget.githubRequests).toBe(500);
    expect(loadConfig({ MANTH_MAX_GITHUB_REQUESTS: "-4" }).budget.githubRequests).toBe(60);
  });
});

describe("safety", () => {
  it("redacts secret-like material", () => {
    const t = `token ghp_${"A".repeat(36)} and sk-${"b".repeat(30)}\napi_key = "abcdefghijkl"\n-----BEGIN RSA PRIVATE KEY-----\nxyz\n-----END RSA PRIVATE KEY-----`;
    const r = redact(t);
    expect(r).not.toMatch(/ghp_A|sk-bbb|abcdefghijkl|xyz/);
    expect(r).toContain("[redacted]");
  });
  it("builds only commit-pinned github.com links", () => {
    const u = pinnedBlobUrl("a/b", "f".repeat(40), "src/x y.ts", [3, 9]);
    expect(u).toBe(`https://github.com/a/b/blob/${"f".repeat(40)}/src/x%20y.ts#L3-L9`);
    expect(() => pinnedBlobUrl("a/b", "main", "x.ts")).toThrow();
    expect(() => pinnedBlobUrl("a/b", "f".repeat(40), "../x")).toThrow();
  });
  it("allows only https github.com external links", () => {
    expect(isSafeExternalUrl("https://github.com/a/b")).toBe(true);
    for (const bad of ["javascript:alert(1)", "http://github.com/a", "https://github.com.evil.io/a", "https://user:pw@github.com/a", "data:text/html,x"])
      expect(isSafeExternalUrl(bad), bad).toBe(false);
  });
  it("classifies source kinds and strips control characters", () => {
    expect(classifyPath("src/memory.ts")).toBe("code");
    expect(classifyPath("test/memory.test.ts")).toBe("test");
    expect(classifyPath("README.md")).toBe("docs");
    expect(classifyPath("package.json")).toBe("manifest");
    expect(cleanText("a\u0000b\u001bc", 10)).toBe("abc");
  });
});

describe("database and graph", () => {
  it("migrates, deduplicates edges and keeps provenance", async () => {
    const db = await openDb("memory");
    const e1 = await addEdge(db, { kind: "CONTRIBUTED_TO", from: ref.dev(1), to: ref.repo(2), status: "observed", sourceLocator: "https://github.com/a/b/graphs/contributors", sourceRevision: null, evidenceId: null }, "fixture");
    const e2 = await addEdge(db, { kind: "CONTRIBUTED_TO", from: ref.dev(1), to: ref.repo(2), status: "observed", sourceLocator: "https://github.com/a/b/graphs/contributors", sourceRevision: null, evidenceId: null }, "fixture");
    expect(e1.id).toBe(e2.id);
    expect((await countGraph(db)).edges).toBe(1);
    const [stored] = await getEdges(db, [e1.id]);
    expect(stored?.sourceLocator).toContain("github.com");
    expect(stored?.status).toBe("observed");
    await expect(addEdge(db, { kind: "OWNS", from: "dev:1; DROP TABLE edges", to: ref.repo(2), status: "observed", sourceLocator: "x", sourceRevision: null, evidenceId: null }, "fixture")).rejects.toThrow();
    await db.close();
  });
});

describe("requirements", () => {
  it("extracts editable inferred capabilities", () => {
    const r = extractRequirements("A local-first memory layer for coding agents with SQLite and an MCP server");
    expect(r.map((x) => x.capability)).toEqual(["Long-term agent memory", "MCP server", "Local storage with SQLite"]);
    expect(r[0]!.priority).toBe("must");
    expect(r.every((x) => x.origin === "inferred" && Requirement.safeParse(x).success)).toBe(true);
  });
  it("falls back to the builder's own words, and explicit capabilities are labeled", () => {
    expect(extractRequirements("Generate knitting patterns from photos")[0]!.keywords).toContain("knitting");
    const e = explicitRequirement("Vector index in Rust");
    expect(e.origin).toBe("explicit");
    expect(e.keywords).toEqual(["vector", "index", "rust"]);
  });
});
