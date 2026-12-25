import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoAllows, publicDemo, RECORDED_RUNS } from "../src/demo/mode.ts";
import { demoPicture, fullSearches, listed, recordedRun, showcase } from "../src/demo/recorded.ts";
import { guard } from "../src/server/api.ts";

afterEach(() => vi.unstubAllEnvs());

describe("public demo", () => {
  it("is always on when Vercel serves it and off on a normal computer", () => {
    expect(publicDemo({ VERCEL: "1", MANTH_MODE: "live" })).toBe(true);
    expect(publicDemo({})).toBe(false);
  });
  it("only knows its own pages", () => {
    for (const p of ["/", "/searches/e05", `/runs/${RECORDED_RUNS[0]}`, `/api/runs/${RECORDED_RUNS[1]}/export`, "/api/img"]) expect(demoAllows(p), p).toBe(true);
    for (const p of ["/ops", "/eval", "/api/runs", "/api/health", "/api/eval", "/api/v1/discoveries", "/runs/run_0000000000000000", `/api/runs/${RECORDED_RUNS[0]}`, `/api/runs/${RECORDED_RUNS[0]}/decision`, "/.env", "/api/img/../runs"]) expect(demoAllows(p), p).toBe(false);
    for (const m of ["POST", "PUT", "DELETE", "PATCH"]) expect(demoAllows("/", m), m).toBe(false);
  });
  it("closes every private route even if the list above were wrong", () => {
    vi.stubEnv("VERCEL", "1");
    expect(guard(new Request("http://127.0.0.1:3100/api/runs", { headers: { host: "127.0.0.1:3100" } }))?.status).toBe(404);
  });
  it("serves the recorded searches and nothing else", () => {
    expect(fullSearches.map((s) => s.id).sort()).toEqual([...RECORDED_RUNS].sort());
    expect(listed).toHaveLength(16);
    expect(listed.every((l) => l.found.length > 0)).toBe(true);
    expect(recordedRun("__proto__")).toBeNull();
    expect(demoPicture(new URLSearchParams({ avatar: "somebody-who-is-not-here" }))).toBe(false);
    expect(demoPicture(new URLSearchParams({ repo: "torvalds/linux" }))).toBe(false);
  });
  it("shows no code from projects without a license", () => {
    for (const s of fullSearches) {
      const v = recordedRun(s.id)!;
      for (const e of v.evidence) if (!v.repos[e.repoFullName]?.license) expect(e.excerpt, e.repoFullName).toBe("");
      expect(v.evidence.some((e) => e.excerpt.length > 100)).toBe(true);
    }
    expect(showcase.parts.some((p) => !p.license && p.evidence)).toBe(false);
  });
  it("carries no keys, addresses or folders from my computer", () => {
    const text = readFileSync("fixtures/recorded/searches.json", "utf8");
    expect(text).not.toMatch(/sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|PRIVATE KEY/);
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[A-Z]:\\\\Users/);
  });
});
